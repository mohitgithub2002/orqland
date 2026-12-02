import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gt, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqListings, orqListingVariants, serviceBookings, serviceOfferings, serviceSlots, type ServiceType } from '@/infrastructure/database/schema';
import { isUniqueViolation, type DbExecutor } from '@/core/utils/db-executor';
import { ORDERABLE_LISTING_STATUSES } from '@/modules/orders/helpers/orderable';
import { AuditService } from '@/modules/orders/services/shared/audit.service';
import { OrqspaceAccessService, type WorkspaceActor } from '@/modules/orders/services/shared/orqspace-access.service';
import type { CreateServiceInput, CreateServiceSlotsInput, UpsertServiceOfferingInput } from '../dto/inputs/booking.inputs';
import type { ServiceBusyTimeType, ServiceOfferingType, ServiceSlotType } from '../dto/types/booking.type';
import { firstConflict, ONE_AT_A_TIME_TYPES, TIME_HOLDING_STATUSES, type TimeRange } from '../helpers/booking-availability';

type ListingRow = typeof orqListings.$inferSelect;
type OfferingRow = typeof serviceOfferings.$inferSelect;

/** How each SERVICE listing is booked, and the predefined slots the workspace publishes. */
@Injectable()
export class ServiceOfferingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly audit: AuditService,
  ) {}

  /** Workspace: every SERVICE listing with its booking configuration (configured = false until set). */
  async listForWorkspace(user: AuthUser, orqspaceId: string): Promise<ServiceOfferingType[]> {
    await this.access.assertCanManage(user, orqspaceId);
    const rows = await this.db
      .select({ listing: orqListings, offering: serviceOfferings })
      .from(orqListings)
      .leftJoin(serviceOfferings, eq(serviceOfferings.listingId, orqListings.id))
      .where(and(eq(orqListings.orqspaceId, orqspaceId), eq(orqListings.listingType, 'SERVICE')))
      .orderBy(asc(orqListings.title));
    return Promise.all(rows.map((r) => this.toType(r.listing, r.offering)));
  }

  /** Customer: the bookable services of a workspace. */
  async listBookable(orqspaceId: string): Promise<ServiceOfferingType[]> {
    const rows = await this.db
      .select({ listing: orqListings, offering: serviceOfferings })
      .from(serviceOfferings)
      .innerJoin(orqListings, eq(orqListings.id, serviceOfferings.listingId))
      .where(
        and(
          eq(serviceOfferings.orqspaceId, orqspaceId),
          eq(serviceOfferings.isActive, true),
          eq(orqListings.isPublic, true),
          inArray(orqListings.status, ORDERABLE_LISTING_STATUSES),
        ),
      )
      .orderBy(asc(orqListings.title));
    return Promise.all(rows.map((r) => this.toType(r.listing, r.offering)));
  }

  /** "Create new service": the SERVICE listing (published, public) and its booking set-up, in one transaction. */
  async create(user: AuthUser, input: CreateServiceInput): Promise<ServiceOfferingType> {
    const actor = await this.access.assertCanManage(user, input.orqspaceId);
    const { orqspaceId, title, description, price, ...setup } = input;
    const dineIn = setup.serviceType === 'DINE_IN';
    const offering: Omit<UpsertServiceOfferingInput, 'listingId'> = {
      ...setup,
      // Seat booking: several seats per booking unless the workspace says otherwise.
      maxGuests: setup.maxGuests ?? (dineIn ? 10 : 1),
      isActive: true,
    };
    this.assertSetup(offering);
    const amount = price.toFixed(2);
    const listing = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(orqListings)
        .values({ ownerId: actor.orqspace.ownerId, orqspaceId, listingType: 'SERVICE', title: title.trim(), description: description?.trim() || null, basePrice: amount, totalPrice: amount, status: 'PUBLISHED', isPublic: true })
        .returning();
      await this.audit.record(tx, { entityType: 'listing', entityId: row.id, action: 'service.created', actorUserId: actor.userId, actorRole: actor.role, after: { title: row.title, price: amount } });
      await this.save(tx, user, actor, row, { listingId: row.id, ...offering });
      return row;
    });
    return this.toType(listing, await this.offering(listing.id));
  }

  async upsert(user: AuthUser, input: UpsertServiceOfferingInput): Promise<ServiceOfferingType> {
    const listing = await this.serviceListing(input.listingId);
    const actor = await this.access.assertCanManage(user, listing.orqspaceId);
    this.assertSetup(input);
    await this.db.transaction((tx) => this.save(tx, user, actor, listing, input));
    return this.toType(listing, await this.offering(listing.id));
  }

  private assertSetup(input: Pick<UpsertServiceOfferingInput, 'serviceType' | 'allowSlotBooking' | 'allowRequests'>) {
    if (input.allowSlotBooking === false && input.allowRequests === false) throw new BadRequestException('Allow slot booking, requests, or both');
    // Dine-in works like seat booking: the workspace publishes time slots with a number of seats; no free requests.
    if (input.serviceType === 'DINE_IN' && input.allowSlotBooking === false) throw new BadRequestException('Dine-in is booked by time slot and seats');
  }

  private async save(tx: DbExecutor, user: AuthUser, actor: WorkspaceActor, listing: ListingRow, input: UpsertServiceOfferingInput) {
    const dineIn = input.serviceType === 'DINE_IN';
    const values = {
      serviceType: input.serviceType,
      durationMinutes: input.durationMinutes,
      allowSlotBooking: dineIn ? true : input.allowSlotBooking,
      allowRequests: dineIn ? false : input.allowRequests,
      preparationMinutes: input.preparationMinutes,
      maxGuests: input.maxGuests,
      priceUnit: input.priceUnit,
      serviceRadiusKm: input.serviceRadiusKm === undefined ? undefined : input.serviceRadiusKm.toFixed(2),
      supportWindowHours: input.supportWindowHours,
      isActive: input.isActive,
      updatedByUserId: user.id,
    };
    const defined = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
    await tx
      .insert(serviceOfferings)
      .values({ listingId: listing.id, orqspaceId: listing.orqspaceId, serviceType: input.serviceType, ...defined })
      .onConflictDoUpdate({ target: serviceOfferings.listingId, set: { ...defined, updatedAt: new Date() } });
    await this.audit.record(tx, { entityType: 'listing', entityId: listing.id, action: 'service.offering_saved', actorUserId: actor.userId, actorRole: actor.role, after: defined });
  }

  /** "Publish slots": one slot per start time, lasting the service duration. Existing start times are skipped. */
  async createSlots(user: AuthUser, input: CreateServiceSlotsInput): Promise<ServiceSlotType[]> {
    const listing = await this.serviceListing(input.listingId);
    await this.access.assertCanManage(user, listing.orqspaceId);
    const offering = await this.offering(listing.id);
    if (!offering) throw new BadRequestException('Set up how this service is booked first');
    if (!offering.allowSlotBooking) throw new BadRequestException('Slot booking is turned off for this service');
    const now = Date.now();
    if (input.startTimes.some((t) => t.getTime() < now)) throw new BadRequestException('Slots must start in the future');
    const values = input.startTimes.map((start) => ({
      orqspaceId: listing.orqspaceId,
      listingId: listing.id,
      startsAt: start,
      endsAt: new Date(start.getTime() + offering.durationMinutes * 60_000),
      capacity: input.capacity,
      createdByUserId: user.id,
    }));
    try {
      await this.db.insert(serviceSlots).values(values).onConflictDoNothing({ target: [serviceSlots.listingId, serviceSlots.startsAt] });
    } catch (error) {
      if (isUniqueViolation(error)) throw new BadRequestException('A slot already starts at one of those times');
      throw error;
    }
    const first = new Date(Math.min(...input.startTimes.map((t) => t.getTime())));
    return this.slots(listing.id, first, new Date(first.getTime() + 120 * 86_400_000), true);
  }

  async closeSlot(user: AuthUser, slotId: string): Promise<ServiceSlotType> {
    const [slot] = await this.db.select().from(serviceSlots).where(eq(serviceSlots.id, slotId));
    if (!slot) throw new NotFoundException('Slot not found');
    await this.access.assertCanManage(user, slot.orqspaceId);
    const [updated] = await this.db.update(serviceSlots).set({ status: 'CLOSED' }).where(eq(serviceSlots.id, slotId)).returning();
    return this.slotType(updated);
  }

  /**
   * Slots between `from` and `to`; customers only see open future slots with room left. For one-at-a-time services a
   * slot that overlaps a booking made outside it (a confirmed request) has no room either.
   */
  async slots(listingId: string, from: Date, to: Date, includeFull = false, includeBooked = false): Promise<ServiceSlotType[]> {
    const rows = await this.db
      .select()
      .from(serviceSlots)
      .where(and(eq(serviceSlots.listingId, listingId), gte(serviceSlots.startsAt, from), lte(serviceSlots.startsAt, to), includeFull ? undefined : eq(serviceSlots.status, 'OPEN')))
      .orderBy(asc(serviceSlots.startsAt))
      .limit(500);
    const offering = await this.offering(listingId);
    const busy = offering && ONE_AT_A_TIME_TYPES.includes(offering.serviceType) && rows.length ? await this.bookedRanges(listingId, rows[0].startsAt, rows[rows.length - 1].endsAt) : [];
    return rows
      .map((s) => {
        const slot = this.slotType(s);
        const blocked = firstConflict({ start: s.startsAt, end: s.endsAt },busy.filter((b) => b.slotId !== s.id));
        return blocked ? { ...slot, available: 0 } : slot;
      })
      .filter((s) => includeFull || ((includeBooked || s.available > 0) && s.startsAt.getTime() > Date.now()));
  }

  /**
   * Times already booked for a one-at-a-time service ("if a time is already booked, show it as unavailable to new
   * users upfront"). No customer details are returned. Empty for seat-based / session services.
   */
  async busyTimes(listingId: string, from: Date, to: Date): Promise<ServiceBusyTimeType[]> {
    const offering = await this.offering(listingId);
    if (!offering || !ONE_AT_A_TIME_TYPES.includes(offering.serviceType)) return [];
    return (await this.bookedRanges(listingId, from, to)).map(({ start, end }) => ({ start, end }));
  }

  /** Throws when [start, end) overlaps another booking of a one-at-a-time service. */
  async assertTimeFree(listingId: string | null, type: ServiceType, range: TimeRange, excludeBookingId?: string) {
    if (!listingId || !ONE_AT_A_TIME_TYPES.includes(type)) return;
    const taken = (await this.bookedRanges(listingId, range.start, range.end)).filter((b) => b.bookingId !== excludeBookingId);
    if (firstConflict(range, taken)) {
      throw new ConflictException({ code: 'TIME_UNAVAILABLE', message: 'That time is already booked. Choose another time.' });
    }
  }

  /** Confirmed (or later) bookings of a listing that overlap [from, to). */
  private async bookedRanges(listingId: string, from: Date, to: Date) {
    const start = sql<Date>`coalesce(${serviceBookings.scheduledStart}, ${serviceBookings.requestedStart})`;
    const end = sql<Date>`coalesce(${serviceBookings.scheduledEnd}, ${serviceBookings.requestedEnd})`;
    const rows = await this.db
      .select({ bookingId: serviceBookings.id, slotId: serviceBookings.slotId, start: serviceBookings.scheduledStart, requestedStart: serviceBookings.requestedStart, end: serviceBookings.scheduledEnd, requestedEnd: serviceBookings.requestedEnd })
      .from(serviceBookings)
      .where(
        and(
          eq(serviceBookings.listingId, listingId),
          or(
            inArray(serviceBookings.status, TIME_HOLDING_STATUSES),
            // A confirmed booking waiting on a time change still holds its confirmed time.
            and(eq(serviceBookings.status, 'TIME_PROPOSED'), eq(serviceBookings.statusBeforeProposal, 'CONFIRMED')),
          ),
          lt(start, to),
          gt(end, from),
          ne(serviceBookings.mode, 'SESSION'),
        ),
      )
      .orderBy(asc(start))
      .limit(500);
    return rows.map((r) => ({ bookingId: r.bookingId, slotId: r.slotId, start: r.start ?? r.requestedStart, end: r.end ?? r.requestedEnd }));
  }

  async slotsForWorkspace(user: AuthUser, listingId: string, from: Date, to: Date) {
    const listing = await this.serviceListing(listingId);
    await this.access.assertCanManage(user, listing.orqspaceId);
    return this.slots(listingId, from, to, true);
  }

  async serviceListing(listingId: string): Promise<ListingRow> {
    const [listing] = await this.db.select().from(orqListings).where(eq(orqListings.id, listingId));
    if (!listing) throw new NotFoundException('Service not found');
    if (listing.listingType !== 'SERVICE') throw new BadRequestException(`${listing.listingType} listings are not booked as services`);
    return listing;
  }

  async offering(listingId: string): Promise<OfferingRow | null> {
    const [row] = await this.db.select().from(serviceOfferings).where(eq(serviceOfferings.listingId, listingId));
    return row ?? null;
  }

  /** The price customers pay: the listing's active (default) variant, else the listing price. */
  async unitPrice(listing: ListingRow): Promise<string> {
    const [variant] = await this.db
      .select({ totalPrice: orqListingVariants.totalPrice })
      .from(orqListingVariants)
      .where(and(eq(orqListingVariants.listingId, listing.id), eq(orqListingVariants.variantStatus, 'ACTIVE')))
      .orderBy(asc(orqListingVariants.totalPrice))
      .limit(1);
    return variant?.totalPrice ?? listing.totalPrice;
  }

  slotType(s: typeof serviceSlots.$inferSelect): ServiceSlotType {
    return { id: s.id, listingId: s.listingId, startsAt: s.startsAt, endsAt: s.endsAt, capacity: s.capacity, booked: s.booked, available: Math.max(0, s.capacity - s.booked), status: s.status };
  }

  private async toType(listing: ListingRow, o: OfferingRow | null): Promise<ServiceOfferingType> {
    return {
      listingId: listing.id,
      orqspaceId: listing.orqspaceId,
      title: listing.title,
      imageUrl: listing.images?.[0] ?? null,
      price: await this.unitPrice(listing),
      serviceType: o?.serviceType ?? 'AT_PROVIDER_LOCATION',
      durationMinutes: o?.durationMinutes ?? 60,
      allowSlotBooking: o?.allowSlotBooking ?? true,
      allowRequests: o?.allowRequests ?? true,
      preparationMinutes: o?.preparationMinutes ?? 15,
      maxGuests: o?.maxGuests ?? 1,
      priceUnit: o?.priceUnit ?? 'PER_PERSON',
      serviceRadiusKm: o?.serviceRadiusKm ?? null,
      supportWindowHours: o?.supportWindowHours ?? 24,
      isActive: o?.isActive ?? false,
      configured: !!o,
    };
  }
}

export const nowPlus = (minutes: number) => sql`now() + make_interval(mins => ${minutes})`;
