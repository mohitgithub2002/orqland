import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { isUniqueViolation, type DbExecutor, type DbTx } from '@/core/utils/db-executor';
import { fromPaise, toPaise } from '@/core/utils/money';
import { generateRentalNumber } from '@/core/utils/public-codes';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqListingVariants, orqUserAddresses, orqUsers, rentalBookings, rentalEvents, rentalExtensionRequests, type ActorRole, type RentalStatus } from '@/infrastructure/database/schema';
import { DeliveryNotifierService } from '@/modules/delivery/services/notifications/delivery-notifier.service';
import { OrderTimingService } from '@/modules/orders/services/lifecycle/order-timing.service';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { room } from '@/modules/realtime/realtime.types';
import type {
  ConfirmRentalReturnInput,
  InspectRentalInput,
  OrqspaceRentalsFilterInput,
  RentalActionInput,
  RentalEventType,
  RentalPageType,
  RentalReasonInput,
  RentalSummaryType,
  RentalType,
  RequestRentalExtensionInput,
  RequestRentalInput,
  RespondToExtensionInput,
} from '../dto/rental.dto';
import { billableUnits, canRentalTransition, chargesOnReturn, RENTAL_STATUS_TITLE, UNIT_MS } from '../helpers/rental-pricing';
import { overdueCondition, RENTAL_QUEUES, rentalQueueCondition, type RentalQueue } from '../helpers/rental-queues';
import { RentalOfferingsService } from './rental-offerings.service';

type RentalRow = typeof rentalBookings.$inferSelect;
type Viewer = 'WORKSPACE' | 'CUSTOMER';
type Actor = { userId: string | null; role: ActorRole };

const fmt = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

/** Rental seller workflow (Order lifecycle PDF "RENTAL"). */
@Injectable()
export class RentalsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly offerings: RentalOfferingsService,
    private readonly notifier: DeliveryNotifierService,
    private readonly timing: OrderTimingService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  // ── 1. New rental request ──────────────────────────────────────────────

  async request(user: AuthUser, input: RequestRentalInput): Promise<RentalType> {
    const replay = await this.byKey(user.id, input.idempotencyKey);
    if (replay) return this.getForCustomer(user, replay.id);
    const listing = await this.offerings.rentalListing(input.listingId);
    if (listing.ownerId === user.id) throw new BadRequestException('You cannot rent your own item');
    const offering = await this.offerings.offering(listing.id);
    if (!offering?.isActive) throw new BadRequestException('This item is not available to rent');
    if (input.mode === 'INSTANT' && !offering.allowInstant) throw new BadRequestException('Choose a scheduled rental for this item');
    if (input.mode === 'SCHEDULED' && !offering.allowScheduled) throw new BadRequestException('This item is only rented instantly');
    if (input.handoverMethod === 'SELLER_DELIVERY' && !offering.offersDelivery) throw new BadRequestException('The seller does not deliver this item — choose customer pickup');
    if (input.returnMethod === 'SELLER_PICKUP' && !offering.offersPickupReturn) throw new BadRequestException('The seller does not collect this item — choose customer return');
    if (input.endAt <= input.startAt) throw new BadRequestException('The return time must be after the start');
    if (input.startAt.getTime() < Date.now() - 5 * 60_000) throw new BadRequestException('The rental cannot start in the past');
    const units = billableUnits(input.startAt, input.endAt, offering.rateUnit, offering.minUnits);
    if (units > offering.maxUnits) throw new BadRequestException(`This item can be rented for up to ${offering.maxUnits} ${offering.rateUnit.toLowerCase()}s`);
    const variant = await this.offerings.variantFor(listing, input.variantId);
    const free = await this.offerings.available(this.db, variant, input.startAt, input.endAt);
    if (free !== null && free < input.quantity) throw new ConflictException({ code: 'NOT_AVAILABLE', message: free ? `Only ${free} available for those dates` : 'Not available for those dates' });

    const needsAddress = input.handoverMethod === 'SELLER_DELIVERY' || input.returnMethod === 'SELLER_PICKUP';
    if (needsAddress && !input.addressId) throw new BadRequestException('Add the address for delivery / pickup');
    const address = input.addressId ? await this.address(user.id, input.addressId) : null;
    const [u] = await this.db.select().from(orqUsers).where(eq(orqUsers.id, user.id));
    const rate = toPaise(variant.totalPrice);
    try {
      const row = await this.db.transaction(async (tx) => {
        const [r] = await tx
          .insert(rentalBookings)
          .values({
            rentalNumber: generateRentalNumber(),
            orqspaceId: listing.orqspaceId,
            listingId: listing.id,
            variantId: variant.id,
            customerId: user.id,
            mode: input.mode,
            title: listing.title,
            variantLabel: listing.hasVariants ? variant.type : null,
            imageUrl: listing.images?.[0] ?? null,
            quantity: input.quantity,
            rateUnit: offering.rateUnit,
            rateAmount: fromPaise(rate),
            depositAmount: fromPaise(toPaise(offering.depositAmount) * input.quantity),
            startAt: input.startAt,
            endAt: input.endAt,
            originalEndAt: input.endAt,
            handoverMethod: input.handoverMethod,
            returnMethod: input.returnMethod,
            customerSnapshot: { name: u.displayName || [u.fname, u.lname].filter(Boolean).join(' ') || u.orqUserId, phone: u.phone, email: u.email, orqUserId: u.orqUserId },
            addressSnapshot: address,
            customerNote: input.note ?? null,
            baseAmount: fromPaise(rate * units * input.quantity),
            paymentMethod: input.paymentMethod,
            idempotencyKey: input.idempotencyKey,
          })
          .returning();
        await tx.insert(rentalEvents).values({ rentalId: r.id, fromStatus: null, toStatus: 'REQUESTED', actorUserId: user.id, actorRole: 'CUSTOMER', metadata: { mode: input.mode } });
        return r;
      });
      this.publish(row);
      await this.notifyWorkspace(row, `New rental request ${row.rentalNumber}`, `${row.title} × ${row.quantity} · ${fmt(row.startAt)} → ${fmt(row.endAt)}`);
      return this.getForCustomer(user, row.id);
    } catch (error) {
      if (isUniqueViolation(error, 'rental_bookings_customer_idempotency_uq')) {
        const again = await this.byKey(user.id, input.idempotencyKey);
        if (again) return this.getForCustomer(user, again.id);
      }
      throw error;
    }
  }

  // ── 2–3. Review → confirmed ────────────────────────────────────────────

  async accept(user: AuthUser, input: RentalActionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    const actor = await this.actor(user, r);
    await this.db.transaction(async (tx) => {
      const [variant] = await tx.select().from(orqListingVariants).where(eq(orqListingVariants.id, r.variantId!)).for('update');
      const free = variant ? await this.offerings.available(tx, variant, r.startAt, r.endAt, r.id) : null;
      if (free !== null && free < r.quantity) throw new ConflictException({ code: 'NOT_AVAILABLE', message: 'The item is already rented out for these dates' });
      await this.transition(tx, r.id, 'CONFIRMED', actor, input.note, { acceptedAt: new Date() });
    });
    await this.notifyCustomer(r, `Rental confirmed: ${r.title}`, `${fmt(r.startAt)} → return by ${fmt(r.endAt)}`);
    return this.getForWorkspace(user, r.id);
  }

  async reject(user: AuthUser, input: RentalReasonInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    await this.transition(this.db, r.id, 'REJECTED', await this.actor(user, r), input.reason, { rejectedAt: new Date(), rejectionReason: input.reason });
    await this.notifyCustomer(r, `Rental declined: ${r.title}`, input.reason);
    return this.getForWorkspace(user, r.id);
  }

  async cancel(user: AuthUser, input: RentalReasonInput, side: Viewer) {
    const r = side === 'CUSTOMER' ? await this.customerRental(user, input.rentalId) : await this.workspaceRental(user, input.rentalId);
    const actor = side === 'CUSTOMER' ? { userId: user.id, role: 'CUSTOMER' as const } : await this.actor(user, r);
    await this.transition(this.db, r.id, 'CANCELLED', actor, input.reason, {
      cancelledAt: new Date(),
      cancellationReason: input.reason,
      cancelledByRole: actor.role,
      ...(r.paymentStatus === 'PAID' ? { paymentStatus: 'REFUND_DUE' as const } : {}),
    });
    if (side === 'CUSTOMER') await this.notifyWorkspace(r, `Rental ${r.rentalNumber} cancelled by the customer`, input.reason);
    else await this.notifyCustomer(r, `Rental cancelled: ${r.title}`, input.reason);
    return side === 'CUSTOMER' ? this.getForCustomer(user, r.id) : this.getForWorkspace(user, r.id);
  }

  // ── 4. Handover ────────────────────────────────────────────────────────

  /** Customer pickup → "Confirm pickup", or seller delivery → "Confirm delivered": the rental becomes active. */
  async confirmHandover(user: AuthUser, input: RentalActionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    const expected: RentalStatus = r.handoverMethod === 'SELLER_DELIVERY' ? 'OUT_FOR_DELIVERY' : 'CONFIRMED';
    if (r.status !== expected) throw new BadRequestException(r.handoverMethod === 'SELLER_DELIVERY' ? 'Start the delivery first' : `A ${r.status.toLowerCase()} rental cannot be handed over`);
    await this.transition(this.db, r.id, 'ACTIVE', await this.actor(user, r), input.note, { handedOverAt: new Date() });
    await this.notifyCustomer(r, `${r.title}: rental active`, `Return due ${fmt(r.endAt)}`);
    return this.getForWorkspace(user, r.id);
  }

  async startDelivery(user: AuthUser, input: RentalActionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    if (r.handoverMethod !== 'SELLER_DELIVERY') throw new BadRequestException('The customer collects this rental');
    await this.transition(this.db, r.id, 'OUT_FOR_DELIVERY', await this.actor(user, r), input.note, { deliveryStartedAt: new Date() });
    await this.notifyCustomer(r, `${r.title} is on the way`, 'The seller started the delivery');
    return this.getForWorkspace(user, r.id);
  }

  // ── 6. Extension request ───────────────────────────────────────────────

  async requestExtension(user: AuthUser, input: RequestRentalExtensionInput) {
    const r = await this.customerRental(user, input.rentalId);
    if (!['CONFIRMED', 'OUT_FOR_DELIVERY', 'ACTIVE'].includes(r.status)) throw new BadRequestException('Only an upcoming or active rental can be extended');
    if (input.newEndAt <= r.endAt) throw new BadRequestException('Choose a return time after the current one');
    const offering = (await this.offerings.offering(r.listingId!))!;
    const extra = this.extraFor(r, input.newEndAt, offering.minUnits);
    if (billableUnits(r.startAt, input.newEndAt, r.rateUnit, offering.minUnits) > offering.maxUnits) throw new BadRequestException(`The rental can last up to ${offering.maxUnits} ${r.rateUnit.toLowerCase()}s`);
    try {
      await this.db.insert(rentalExtensionRequests).values({ rentalId: r.id, currentEndAt: r.endAt, requestedEndAt: input.newEndAt, additionalAmount: fromPaise(extra), note: input.note ?? null });
    } catch (error) {
      if (isUniqueViolation(error, 'rental_extension_requests_open_uq')) throw new BadRequestException('You already asked to extend this rental');
      throw error;
    }
    this.publish(r);
    await this.notifyWorkspace(r, `Extension requested for ${r.rentalNumber}`, `New return ${fmt(input.newEndAt)} · +₹${fromPaise(extra)}`);
    return this.getForCustomer(user, r.id);
  }

  /** Approve → the return time and the rental amount move; reject → the original return time stays. */
  async respondToExtension(user: AuthUser, input: RespondToExtensionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    const actor = await this.actor(user, r);
    await this.db.transaction(async (tx) => {
      const [req] = await tx.select().from(rentalExtensionRequests).where(and(eq(rentalExtensionRequests.rentalId, r.id), eq(rentalExtensionRequests.status, 'PENDING'))).for('update');
      if (!req) throw new BadRequestException('There is no extension request to answer');
      const locked = await this.lock(tx, r.id);
      if (input.approve) {
        const [variant] = await tx.select().from(orqListingVariants).where(eq(orqListingVariants.id, locked.variantId!)).for('update');
        const free = variant ? await this.offerings.available(tx, variant, locked.endAt, req.requestedEndAt, locked.id) : null;
        if (free !== null && free < locked.quantity) throw new ConflictException({ code: 'NOT_AVAILABLE', message: 'The item is booked by someone else in the extra time' });
        const amount = input.additionalAmount ?? req.additionalAmount;
        await tx
          .update(rentalBookings)
          .set({ endAt: req.requestedEndAt, extensionAmount: fromPaise(toPaise(locked.extensionAmount) + toPaise(amount)), overdueNotifiedAt: null, version: locked.version + 1 })
          .where(eq(rentalBookings.id, locked.id));
        await tx.insert(rentalEvents).values({ rentalId: locked.id, fromStatus: locked.status, toStatus: locked.status, actorUserId: actor.userId, actorRole: actor.role, reason: input.note ?? 'Extension approved', metadata: { extendedTo: req.requestedEndAt.toISOString(), amount } });
      }
      await tx
        .update(rentalExtensionRequests)
        .set({ status: input.approve ? 'APPROVED' : 'REJECTED', responseNote: input.note ?? null, respondedAt: new Date(), respondedByUserId: user.id, additionalAmount: input.approve && input.additionalAmount ? input.additionalAmount : req.additionalAmount })
        .where(eq(rentalExtensionRequests.id, req.id));
    });
    this.publish(r);
    await this.notifyCustomer(r, input.approve ? `Extension approved: ${r.title}` : `Extension declined: ${r.title}`, input.note ?? (input.approve ? 'Your new return time is confirmed' : `Please return it by ${fmt(r.endAt)}`));
    return this.getForWorkspace(user, r.id);
  }

  // ── Early closure ──────────────────────────────────────────────────────

  /** Seller or customer asks to close early; the seller then confirms the actual return time (refund calculated). */
  async requestEarlyClosure(user: AuthUser, input: RentalActionInput, side: Viewer) {
    const r = side === 'CUSTOMER' ? await this.customerRental(user, input.rentalId) : await this.workspaceRental(user, input.rentalId);
    if (r.status !== 'ACTIVE') throw new BadRequestException('Only an active rental can be closed early');
    const role: ActorRole = side === 'CUSTOMER' ? 'CUSTOMER' : (await this.actor(user, r)).role;
    const [updated] = await this.db.update(rentalBookings).set({ earlyClosureRequestedAt: new Date(), earlyClosureRequestedByRole: role, earlyClosureNote: input.note ?? null }).where(eq(rentalBookings.id, r.id)).returning();
    this.publish(updated);
    if (side === 'CUSTOMER') await this.notifyWorkspace(r, `Early return requested for ${r.rentalNumber}`, input.note ?? 'Confirm the actual return time when the item is back');
    else await this.notifyCustomer(r, `${r.title}: the seller asked to close the rental early`, input.note ?? 'Arrange the return with the seller');
    return side === 'CUSTOMER' ? this.getForCustomer(user, r.id) : this.getForWorkspace(user, r.id);
  }

  // ── 7. Return ──────────────────────────────────────────────────────────

  async startReturnPickup(user: AuthUser, input: RentalActionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    if (r.returnMethod !== 'SELLER_PICKUP') throw new BadRequestException('The customer returns this rental');
    await this.transition(this.db, r.id, 'RETURN_PICKUP', await this.actor(user, r), input.note, { returnPickupStartedAt: new Date() });
    await this.notifyCustomer(r, `Pickup started for ${r.title}`, 'The seller is on the way to collect the item');
    return this.getForWorkspace(user, r.id);
  }

  /** "Confirm item returned" / "Confirm item collected" with the actual return time (early closure, late fee). */
  async confirmReturn(user: AuthUser, input: ConfirmRentalReturnInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    const expected: RentalStatus = r.returnMethod === 'SELLER_PICKUP' ? 'RETURN_PICKUP' : 'ACTIVE';
    if (r.status !== expected && !(r.status === 'ACTIVE' && r.earlyClosureRequestedAt)) {
      throw new BadRequestException(r.returnMethod === 'SELLER_PICKUP' ? 'Start the pickup first' : `A ${r.status.toLowerCase()} rental cannot be returned`);
    }
    const returnedAt = input.returnedAt ?? new Date();
    if (r.handedOverAt && returnedAt < r.handedOverAt) throw new BadRequestException('The return cannot be before the handover');
    if (returnedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('The return time cannot be in the future');
    const offering = (await this.offerings.offering(r.listingId!))!;
    const charges = chargesOnReturn({
      startAt: r.startAt,
      endAt: r.endAt,
      returnedAt,
      unit: r.rateUnit,
      minUnits: offering.minUnits,
      ratePaise: toPaise(r.rateAmount),
      lateFeePerUnitPaise: toPaise(offering.lateFeePerUnit),
      quantity: r.quantity,
      earlyClosure: !!r.earlyClosureRequestedAt,
    });
    await this.transition(this.db, r.id, 'RETURNED', await this.actor(user, r), null, {
      returnedAt,
      lateFeeAmount: fromPaise(charges.lateFeePaise),
      adjustmentAmount: fromPaise(charges.earlyClosurePaise),
    });
    return this.getForWorkspace(user, r.id);
  }

  // ── 8–9. Inspect → completed ───────────────────────────────────────────

  async inspect(user: AuthUser, input: InspectRentalInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    if (input.condition !== 'GOOD' && !input.notes?.trim()) throw new BadRequestException('Describe the damage or missing items');
    const damage = input.condition === 'GOOD' ? 0 : toPaise(input.damageAmount ?? '0');
    const final = toPaise(r.baseAmount) + toPaise(r.extensionAmount) + toPaise(r.lateFeeAmount) + damage + toPaise(r.adjustmentAmount);
    await this.transition(this.db, r.id, 'COMPLETED', await this.actor(user, r), input.notes ?? null, {
      inspectedAt: new Date(),
      completedAt: new Date(),
      itemCondition: input.condition,
      inspectionNotes: input.notes ?? null,
      damageAmount: fromPaise(damage),
      finalAmount: fromPaise(Math.max(0, final)),
    });
    await this.notifyCustomer(r, `Rental closed: ${r.title}`, `Final amount ₹${fromPaise(Math.max(0, final))}${damage ? ` (includes ₹${fromPaise(damage)} for ${input.condition === 'DAMAGED' ? 'damage' : 'missing items'})` : ''}`);
    return this.getForWorkspace(user, r.id);
  }

  async markPaid(user: AuthUser, input: RentalActionInput) {
    const r = await this.workspaceRental(user, input.rentalId);
    await this.actor(user, r);
    const [updated] = await this.db.update(rentalBookings).set({ paymentStatus: 'PAID' }).where(eq(rentalBookings.id, r.id)).returning();
    this.publish(updated);
    return this.getForWorkspace(user, r.id);
  }

  /** Automatic status: tells both sides once when an active rental passes its return time (OVERDUE). */
  async notifyOverdue(): Promise<number> {
    const due = await this.db
      .update(rentalBookings)
      .set({ overdueNotifiedAt: sql`now()` })
      .where(and(overdueCondition(), isNull(rentalBookings.overdueNotifiedAt)))
      .returning();
    for (const r of due) {
      this.publish(r);
      await this.notifyCustomer(r, `Overdue: return ${r.title}`, `It was due ${fmt(r.endAt)}. Late fees may apply.`);
      await this.notifyWorkspace(r, `Rental ${r.rentalNumber} is overdue`, `Was due ${fmt(r.endAt)}`);
    }
    return due.length;
  }

  // ── queries ────────────────────────────────────────────────────────────

  async listForWorkspace(user: AuthUser, f: OrqspaceRentalsFilterInput): Promise<RentalPageType> {
    await this.access.assertCanManage(user, f.orqspaceId);
    const conditions: SQL[] = [eq(rentalBookings.orqspaceId, f.orqspaceId)];
    const q = f.queue ? rentalQueueCondition(f.queue) : undefined;
    if (q) conditions.push(q);
    const where = and(...conditions);
    const [{ total }] = await this.db.select({ total: count() }).from(rentalBookings).where(where);
    const rows = await this.db
      .select()
      .from(rentalBookings)
      .where(where)
      .orderBy(...(f.queue === 'ACTIVE' || f.queue === 'OVERDUE' ? [asc(rentalBookings.endAt)] : f.queue === 'UPCOMING' || f.queue === 'REQUESTS' ? [asc(rentalBookings.startAt)] : [desc(rentalBookings.updatedAt)]))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    return { items: await this.toTypes(rows, 'WORKSPACE'), total, page: f.page, pageSize: f.pageSize };
  }

  async listForCustomer(user: AuthUser): Promise<RentalPageType> {
    const rows = await this.db.select().from(rentalBookings).where(eq(rentalBookings.customerId, user.id)).orderBy(desc(rentalBookings.createdAt)).limit(50);
    return { items: await this.toTypes(rows, 'CUSTOMER'), total: rows.length, page: 1, pageSize: 50 };
  }

  async summary(user: AuthUser, orqspaceId: string): Promise<RentalSummaryType> {
    await this.access.assertCanManage(user, orqspaceId);
    const tz = (await this.timing.settings(orqspaceId)).timezone;
    const monthStart = sql`(date_trunc('month', now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz})`;
    const [row] = await this.db
      .select({ revenue: sql<string>`coalesce(sum(${rentalBookings.finalAmount}) FILTER (WHERE ${rentalBookings.status} = 'COMPLETED' AND ${rentalBookings.completedAt} >= ${monthStart}), 0)` })
      .from(rentalBookings)
      .where(eq(rentalBookings.orqspaceId, orqspaceId));
    const tabs = await Promise.all(
      RENTAL_QUEUES.map(async (queue) => {
        const c = rentalQueueCondition(queue);
        const [{ n }] = await this.db.select({ n: count() }).from(rentalBookings).where(c ? and(eq(rentalBookings.orqspaceId, orqspaceId), c) : eq(rentalBookings.orqspaceId, orqspaceId));
        return { queue, count: n };
      }),
    );
    const tab = (q: RentalQueue) => tabs.find((t) => t.queue === q)!.count;
    return { totalRevenue: fromPaise(toPaise(row.revenue)), active: tab('ACTIVE'), overdue: tab('OVERDUE'), requests: tab('REQUESTS'), tabs };
  }

  async getForWorkspace(user: AuthUser, rentalId: string): Promise<RentalType> {
    const r = await this.workspaceRental(user, rentalId);
    return (await this.toTypes([r], 'WORKSPACE'))[0];
  }

  async getForCustomer(user: AuthUser, rentalId: string): Promise<RentalType> {
    const r = await this.customerRental(user, rentalId);
    return (await this.toTypes([r], 'CUSTOMER'))[0];
  }

  async events(rentalId: string): Promise<RentalEventType[]> {
    return this.db
      .select({ id: rentalEvents.id, fromStatus: rentalEvents.fromStatus, toStatus: rentalEvents.toStatus, actorRole: rentalEvents.actorRole, reason: rentalEvents.reason, createdAt: rentalEvents.createdAt })
      .from(rentalEvents)
      .where(eq(rentalEvents.rentalId, rentalId))
      .orderBy(asc(rentalEvents.createdAt));
  }

  async toTypes(rows: RentalRow[], viewer: Viewer, now = new Date()): Promise<RentalType[]> {
    if (!rows.length) return [];
    const pending = await this.db
      .select()
      .from(rentalExtensionRequests)
      .where(
        and(
          inArray(
            rentalExtensionRequests.rentalId,
            rows.map((r) => r.id),
          ),
          eq(rentalExtensionRequests.status, 'PENDING'),
        ),
      );
    const pendingBy = new Map(pending.map((p) => [p.rentalId, p]));
    return rows.map((r) => {
      const live = ['ACTIVE', 'RETURN_PICKUP'].includes(r.status);
      const overMs = live ? now.getTime() - r.endAt.getTime() : 0;
      const isOverdue = overMs > 0;
      const running = toPaise(r.baseAmount) + toPaise(r.extensionAmount) + toPaise(r.lateFeeAmount) + toPaise(r.damageAmount) + toPaise(r.adjustmentAmount);
      return {
        ...r,
        statusTitle: isOverdue ? 'Overdue' : RENTAL_STATUS_TITLE[r.status],
        units: Math.max(1, Math.ceil((r.endAt.getTime() - r.startAt.getTime()) / UNIT_MS[r.rateUnit])),
        totalAmount: r.finalAmount ?? fromPaise(running),
        isOverdue,
        overdueMinutes: isOverdue ? Math.floor(overMs / 60_000) : 0,
        remainingMinutes: live && !isOverdue ? Math.ceil(-overMs / 60_000) : null,
        pendingExtension: pendingBy.get(r.id) ?? null,
        actions: this.actionsFor(r, viewer, !!pendingBy.get(r.id)),
      };
    });
  }

  // ── helpers ────────────────────────────────────────────────────────────

  private actionsFor(r: RentalRow, viewer: Viewer, extensionPending: boolean): string[] {
    const a: string[] = [];
    if (viewer === 'WORKSPACE') {
      if (r.status === 'REQUESTED') a.push('ACCEPT', 'REJECT');
      if (r.status === 'CONFIRMED') a.push(r.handoverMethod === 'SELLER_DELIVERY' ? 'START_DELIVERY' : 'CONFIRM_PICKUP');
      if (r.status === 'OUT_FOR_DELIVERY') a.push('CONFIRM_DELIVERED');
      if (r.status === 'ACTIVE') a.push(r.returnMethod === 'SELLER_PICKUP' ? 'START_PICKUP' : 'CONFIRM_RETURNED', 'CLOSE_EARLY');
      if (r.status === 'ACTIVE' && r.earlyClosureRequestedAt && r.returnMethod === 'SELLER_PICKUP') a.push('CONFIRM_RETURNED');
      if (r.status === 'RETURN_PICKUP') a.push('CONFIRM_COLLECTED');
      if (r.status === 'RETURNED') a.push('INSPECT');
      if (extensionPending) a.push('APPROVE_EXTENSION', 'REJECT_EXTENSION');
      if (['REQUESTED', 'CONFIRMED'].includes(r.status)) a.push('CANCEL');
      if (r.paymentStatus === 'PENDING' && ['ACTIVE', 'RETURN_PICKUP', 'RETURNED', 'COMPLETED'].includes(r.status)) a.push('MARK_PAID');
    } else {
      if (['REQUESTED', 'CONFIRMED'].includes(r.status)) a.push('CANCEL');
      if (['CONFIRMED', 'OUT_FOR_DELIVERY', 'ACTIVE'].includes(r.status) && !extensionPending) a.push('EXTEND');
      if (r.status === 'ACTIVE' && !r.earlyClosureRequestedAt) a.push('CLOSE_EARLY');
    }
    return [...new Set(a)];
  }

  private extraFor(r: RentalRow, newEnd: Date, minUnits: number): number {
    const extraUnits = billableUnits(r.startAt, newEnd, r.rateUnit, minUnits) - billableUnits(r.startAt, r.endAt, r.rateUnit, minUnits);
    return Math.max(0, extraUnits) * toPaise(r.rateAmount) * r.quantity;
  }

  private async transition(exec: DbExecutor, rentalId: string, to: RentalStatus, actor: Actor, reason: string | null | undefined, patch: Partial<RentalRow>) {
    const updated = await exec.transaction(async (tx) => {
      const r = await this.lock(tx, rentalId);
      if (!canRentalTransition(r.status, to, actor.role)) {
        throw new BadRequestException({ code: 'INVALID_RENTAL_TRANSITION', message: `A ${r.status.toLowerCase().replace(/_/g, ' ')} rental cannot move to ${to.toLowerCase().replace(/_/g, ' ')}` });
      }
      const [row] = await tx
        .update(rentalBookings)
        .set({ ...patch, status: to, version: r.version + 1 })
        .where(and(eq(rentalBookings.id, r.id), eq(rentalBookings.version, r.version)))
        .returning();
      if (!row) throw new ConflictException('The rental was updated, retry');
      await tx.insert(rentalEvents).values({ rentalId: r.id, fromStatus: r.status, toStatus: to, actorUserId: actor.userId, actorRole: actor.role, reason: reason ?? null });
      return row;
    });
    this.publish(updated);
    return updated;
  }

  private async lock(tx: DbTx, rentalId: string): Promise<RentalRow> {
    const [r] = await tx.select().from(rentalBookings).where(eq(rentalBookings.id, rentalId)).for('update');
    if (!r) throw new NotFoundException('Rental not found');
    return r;
  }

  private publish(r: Pick<RentalRow, 'id' | 'orqspaceId' | 'customerId' | 'status'>) {
    this.realtime?.publish({ event: 'rental.updated', rooms: [room('orqspace', r.orqspaceId), room('rental', r.id), room('user', r.customerId)], payload: { rentalId: r.id, status: r.status } });
  }

  private notifyCustomer(r: Pick<RentalRow, 'id' | 'customerId'>, title: string, body: string) {
    return this.notifier.send({ userId: r.customerId, type: 'RENTAL_UPDATE', title, body, data: { rentalId: r.id } });
  }

  private notifyWorkspace(r: Pick<RentalRow, 'id' | 'orqspaceId'>, title: string, body: string) {
    return this.notifier.sendToWorkspace(r.orqspaceId, { type: 'RENTAL_UPDATE', title, body, data: { rentalId: r.id } });
  }

  private async actor(user: AuthUser, r: RentalRow): Promise<Actor> {
    const a = await this.access.assertCanManage(user, r.orqspaceId);
    return { userId: a.userId, role: a.role };
  }

  private async find(rentalId: string): Promise<RentalRow> {
    const [r] = await this.db.select().from(rentalBookings).where(eq(rentalBookings.id, rentalId));
    if (!r) throw new NotFoundException('Rental not found');
    return r;
  }

  private async workspaceRental(user: AuthUser, rentalId: string) {
    const r = await this.find(rentalId);
    await this.access.assertCanManage(user, r.orqspaceId);
    return r;
  }

  private async customerRental(user: AuthUser, rentalId: string) {
    const r = await this.find(rentalId);
    if (r.customerId !== user.id) throw new NotFoundException('Rental not found');
    return r;
  }

  private async byKey(customerId: string, key: string) {
    const [r] = await this.db.select().from(rentalBookings).where(and(eq(rentalBookings.customerId, customerId), eq(rentalBookings.idempotencyKey, key)));
    return r ?? null;
  }

  private async address(userId: string, addressId: string) {
    const [a] = await this.db.select().from(orqUserAddresses).where(and(eq(orqUserAddresses.id, addressId), eq(orqUserAddresses.userId, userId)));
    if (!a) throw new NotFoundException('Address not found');
    return {
      recipientName: a.recipientName,
      recipientPhone: a.recipientPhone,
      doorNo: a.doorNo,
      street: a.street,
      landmark: a.landmark,
      city: a.city,
      district: a.district,
      state: a.state,
      country: a.country,
      pincode: a.pincode,
      latitude: a.latitude === null ? null : Number(a.latitude),
      longitude: a.longitude === null ? null : Number(a.longitude),
    };
  }
}
