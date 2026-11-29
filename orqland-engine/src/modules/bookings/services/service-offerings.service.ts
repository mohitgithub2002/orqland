import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqListings, orqListingVariants, serviceOfferings, serviceSlots } from '@/infrastructure/database/schema';
import { isUniqueViolation } from '@/core/utils/db-executor';
import { ORDERABLE_LISTING_STATUSES } from '@/modules/orders/helpers/orderable';
import { AuditService } from '@/modules/orders/services/shared/audit.service';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import type { CreateServiceSlotsInput, UpsertServiceOfferingInput } from '../dto/inputs/booking.inputs';
import type { ServiceOfferingType, ServiceSlotType } from '../dto/types/booking.type';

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

  async upsert(user: AuthUser, input: UpsertServiceOfferingInput): Promise<ServiceOfferingType> {
    const listing = await this.serviceListing(input.listingId);
    const actor = await this.access.assertCanManage(user, listing.orqspaceId);
    if (input.allowSlotBooking === false && input.allowRequests === false) throw new BadRequestException('Allow slot booking, requests, or both');
    const values = {
      serviceType: input.serviceType,
      durationMinutes: input.durationMinutes,
      allowSlotBooking: input.allowSlotBooking,
      allowRequests: input.allowRequests,
      preparationMinutes: input.preparationMinutes,
      maxGuests: input.maxGuests,
      priceUnit: input.priceUnit,
      serviceRadiusKm: input.serviceRadiusKm === undefined ? undefined : input.serviceRadiusKm.toFixed(2),
      supportWindowHours: input.supportWindowHours,
      isActive: input.isActive,
      updatedByUserId: user.id,
    };
    const defined = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
    await this.db.transaction(async (tx) => {
      await tx
        .insert(serviceOfferings)
        .values({ listingId: listing.id, orqspaceId: listing.orqspaceId, serviceType: input.serviceType, ...defined })
        .onConflictDoUpdate({ target: serviceOfferings.listingId, set: { ...defined, updatedAt: new Date() } });
      await this.audit.record(tx, { entityType: 'listing', entityId: listing.id, action: 'service.offering_saved', actorUserId: actor.userId, actorRole: actor.role, after: defined });
    });
    return this.toType(listing, await this.offering(listing.id));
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

  /** Slots between `from` and `to`; customers only see open future slots with room left. */
  async slots(listingId: string, from: Date, to: Date, includeFull = false): Promise<ServiceSlotType[]> {
    const rows = await this.db
      .select()
      .from(serviceSlots)
      .where(and(eq(serviceSlots.listingId, listingId), gte(serviceSlots.startsAt, from), lte(serviceSlots.startsAt, to), includeFull ? undefined : eq(serviceSlots.status, 'OPEN')))
      .orderBy(asc(serviceSlots.startsAt))
      .limit(500);
    return rows.map((s) => this.slotType(s)).filter((s) => includeFull || (s.available > 0 && s.startsAt.getTime() > Date.now()));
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
