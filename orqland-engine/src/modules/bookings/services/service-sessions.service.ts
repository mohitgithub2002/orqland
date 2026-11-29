import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { bookingsConfig } from '@/config/bookings.config';
import { isUniqueViolation } from '@/core/utils/db-executor';
import { fromPaise, toPaise } from '@/core/utils/money';
import { generateBookingNumber, generateSessionNumber } from '@/core/utils/public-codes';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqspaceDeliverySettings, orqUsers, serviceBookingEvents, serviceBookings, serviceSessions, type ServiceSessionStatus } from '@/infrastructure/database/schema';
import { DeliveryNotifierService } from '@/modules/delivery/services/notifications/delivery-notifier.service';
import { AuditService } from '@/modules/orders/services/shared/audit.service';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { room } from '@/modules/realtime/realtime.types';
import type { BookSessionInput, CreateServiceSessionInput, SessionActionInput, SessionMeetingLinkInput, SessionReasonInput } from '../dto/inputs/booking.inputs';
import type { ServiceBookingType, ServiceSessionType } from '../dto/types/booking.type';
import { SESSION_TYPES } from '../helpers/booking-flows';
import { BookingLifecycleService } from './booking-lifecycle.service';
import { BookingQueryService } from './booking-query.service';
import { ServiceOfferingsService } from './service-offerings.service';

type SessionRow = typeof serviceSessions.$inferSelect;

const BOOKABLE: ServiceSessionStatus[] = ['PUBLISHED', 'PREPARING'];

/**
 * Slot-based sessions (PDF "SERVICE" 5–7: event, workshop, online): Session created → Publish → Bookings received →
 * Upcoming → Start preparation → Send participant reminders (online: add the meeting link — mandatory one hour before —
 * and send it) → Start → Complete. Participants are service bookings in SESSION mode.
 */
@Injectable()
export class ServiceSessionsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly audit: AuditService,
    private readonly offerings: ServiceOfferingsService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly bookings: BookingQueryService,
    private readonly notifier: DeliveryNotifierService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  // ── workspace ──────────────────────────────────────────────────────────

  async create(user: AuthUser, input: CreateServiceSessionInput): Promise<ServiceSessionType> {
    const listing = await this.offerings.serviceListing(input.listingId);
    const actor = await this.access.assertCanManage(user, listing.orqspaceId);
    const offering = await this.offerings.offering(listing.id);
    if (!offering || !SESSION_TYPES.includes(offering.serviceType)) throw new BadRequestException('Set this service up as an event, workshop or online session first');
    if (input.endsAt <= input.startsAt) throw new BadRequestException('The session must end after it starts');
    if (input.startsAt.getTime() < Date.now()) throw new BadRequestException('The session must start in the future');
    const [settings] = await this.db.select({ address: orqspaceDeliverySettings.pickupAddress }).from(orqspaceDeliverySettings).where(eq(orqspaceDeliverySettings.orqspaceId, listing.orqspaceId));
    const [row] = await this.db
      .insert(serviceSessions)
      .values({
        sessionNumber: generateSessionNumber(),
        orqspaceId: listing.orqspaceId,
        listingId: listing.id,
        serviceType: offering.serviceType,
        title: input.title?.trim() || listing.title,
        description: input.description ?? null,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        capacity: input.capacity,
        seatPrice: input.seatPrice ?? (await this.offerings.unitPrice(listing)),
        venue: offering.serviceType === 'ONLINE' ? null : (settings?.address ?? null),
        meetingLink: input.meetingLink ?? null,
        meetingLinkAddedAt: input.meetingLink ? new Date() : null,
        createdByUserId: actor.userId,
      })
      .returning();
    return this.toType(row);
  }

  publish(user: AuthUser, input: SessionActionInput) {
    return this.move(user, input.sessionId, ['DRAFT'], 'PUBLISHED', { publishedAt: new Date() });
  }

  startPreparation(user: AuthUser, input: SessionActionInput) {
    return this.move(user, input.sessionId, ['PUBLISHED'], 'PREPARING', { preparationStartedAt: new Date() });
  }

  async setMeetingLink(user: AuthUser, input: SessionMeetingLinkInput): Promise<ServiceSessionType> {
    const s = await this.workspaceSession(user, input.sessionId);
    if (s.serviceType !== 'ONLINE') throw new BadRequestException('Only online sessions have a meeting link');
    if (['COMPLETED', 'CANCELLED'].includes(s.status)) throw new BadRequestException('The session has ended');
    const [updated] = await this.db
      .update(serviceSessions)
      .set({ meetingLink: input.meetingLink, meetingLinkAddedAt: new Date(), meetingLinkSentAt: s.meetingLink === input.meetingLink ? s.meetingLinkSentAt : null })
      .where(eq(serviceSessions.id, s.id))
      .returning();
    this.emit(updated);
    if (input.send) return this.sendReminders(user, { sessionId: s.id });
    return this.toType(updated);
  }

  /** "Send participant reminders" (and, for online sessions, "Send meeting link & reminders"). */
  async sendReminders(user: AuthUser, input: SessionActionInput): Promise<ServiceSessionType> {
    const s = await this.workspaceSession(user, input.sessionId);
    if (!['PUBLISHED', 'PREPARING', 'LIVE'].includes(s.status)) throw new BadRequestException('Publish the session first');
    if (s.serviceType === 'ONLINE' && !s.meetingLink) throw new BadRequestException('Add the meeting link before sending reminders');
    await this.remind(s);
    return this.toType((await this.find(s.id))!);
  }

  /** "Start event / workshop / session": participants move to in progress. An online session needs its link. */
  async start(user: AuthUser, input: SessionActionInput): Promise<ServiceSessionType> {
    const s = await this.workspaceSession(user, input.sessionId);
    if (s.serviceType === 'ONLINE' && !s.meetingLink) throw new BadRequestException({ code: 'MEETING_LINK_REQUIRED', message: 'Add the meeting link before starting the online session' });
    if (s.serviceType === 'ONLINE' && !s.meetingLinkSentAt) await this.remind(s);
    const updated = await this.move(user, s.id, ['PUBLISHED', 'PREPARING'], 'LIVE', { startedAt: new Date() });
    await this.moveParticipants(s.id, ['CONFIRMED'], 'IN_PROGRESS');
    return updated;
  }

  async complete(user: AuthUser, input: SessionActionInput): Promise<ServiceSessionType> {
    const updated = await this.move(user, input.sessionId, ['LIVE'], 'COMPLETED', { completedAt: new Date() });
    await this.moveParticipants(input.sessionId, ['IN_PROGRESS'], 'COMPLETED');
    return updated;
  }

  async cancel(user: AuthUser, input: SessionReasonInput): Promise<ServiceSessionType> {
    const updated = await this.move(user, input.sessionId, ['DRAFT', 'PUBLISHED', 'PREPARING'], 'CANCELLED', { cancelledAt: new Date(), cancellationReason: input.reason });
    const participants = await this.db.select().from(serviceBookings).where(and(eq(serviceBookings.sessionId, input.sessionId), inArray(serviceBookings.status, ['PENDING', 'CONFIRMED'])));
    for (const p of participants) {
      await this.lifecycle.transition({ bookingId: p.id, to: 'CANCELLED', actor: { userId: user.id, role: 'WORKSPACE' }, reason: input.reason, patch: p.paymentStatus === 'PAID' ? { paymentStatus: 'REFUND_DUE' } : {} });
      await this.lifecycle.notifyCustomer(p, `${p.title} was cancelled`, input.reason);
    }
    return updated;
  }

  async listForWorkspace(user: AuthUser, orqspaceId: string, includePast: boolean): Promise<ServiceSessionType[]> {
    await this.access.assertCanManage(user, orqspaceId);
    const rows = await this.db
      .select()
      .from(serviceSessions)
      .where(and(eq(serviceSessions.orqspaceId, orqspaceId), includePast ? undefined : gte(serviceSessions.endsAt, sql`now() - interval '1 day'`)))
      .orderBy(includePast ? desc(serviceSessions.startsAt) : asc(serviceSessions.startsAt))
      .limit(100);
    return rows.map((r) => this.toType(r));
  }

  async getForWorkspace(user: AuthUser, sessionId: string): Promise<ServiceSessionType> {
    return this.toType(await this.workspaceSession(user, sessionId));
  }

  async participants(sessionId: string): Promise<ServiceBookingType[]> {
    const rows = await this.db.select().from(serviceBookings).where(eq(serviceBookings.sessionId, sessionId)).orderBy(asc(serviceBookings.createdAt));
    return this.bookings.toTypes(rows, 'WORKSPACE');
  }

  // ── customer ───────────────────────────────────────────────────────────

  async listPublished(orqspaceId: string): Promise<ServiceSessionType[]> {
    const rows = await this.db
      .select()
      .from(serviceSessions)
      .where(and(eq(serviceSessions.orqspaceId, orqspaceId), inArray(serviceSessions.status, BOOKABLE), gte(serviceSessions.startsAt, sql`now()`)))
      .orderBy(asc(serviceSessions.startsAt))
      .limit(100);
    return rows.map((r) => ({ ...this.toType(r), meetingLink: null, actions: [] }));
  }

  /** "Bookings received": a seat is confirmed at once while there is room. */
  async bookSeat(user: AuthUser, input: BookSessionInput): Promise<ServiceBookingType> {
    const [existing] = await this.db.select().from(serviceBookings).where(and(eq(serviceBookings.customerId, user.id), eq(serviceBookings.idempotencyKey, input.idempotencyKey)));
    if (existing) return this.bookings.getForCustomer(user, existing.id);
    const s = await this.find(input.sessionId);
    if (!s || !BOOKABLE.includes(s.status) || s.startsAt.getTime() <= Date.now()) throw new BadRequestException('This session is not open for booking');
    const [u] = await this.db.select().from(orqUsers).where(eq(orqUsers.id, user.id));
    const unit = toPaise(s.seatPrice);
    try {
      const row = await this.db.transaction(async (tx) => {
        const taken = await tx
          .update(serviceSessions)
          .set({ booked: sql`${serviceSessions.booked} + ${input.guests}` })
          .where(and(eq(serviceSessions.id, s.id), inArray(serviceSessions.status, BOOKABLE), sql`${serviceSessions.booked} + ${input.guests} <= ${serviceSessions.capacity}`))
          .returning({ id: serviceSessions.id });
        if (!taken.length) throw new ConflictException({ code: 'SESSION_FULL', message: 'Not enough seats left in this session' });
        const [b] = await tx
          .insert(serviceBookings)
          .values({
            bookingNumber: generateBookingNumber(),
            orqspaceId: s.orqspaceId,
            listingId: s.listingId,
            customerId: user.id,
            sessionId: s.id,
            serviceType: s.serviceType,
            mode: 'SESSION',
            status: 'CONFIRMED',
            title: s.title,
            durationMinutes: Math.max(5, Math.min(1440, Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60_000))),
            guests: input.guests,
            priceUnit: 'PER_PERSON',
            unitPrice: s.seatPrice,
            totalAmount: fromPaise(unit * input.guests),
            paymentMethod: input.paymentMethod,
            customerSnapshot: { name: u.displayName || [u.fname, u.lname].filter(Boolean).join(' ') || u.orqUserId, phone: u.phone, email: u.email, orqUserId: u.orqUserId },
            serviceAddress: s.venue,
            customerNote: input.note ?? null,
            requestedStart: s.startsAt,
            requestedEnd: s.endsAt,
            scheduledStart: s.startsAt,
            scheduledEnd: s.endsAt,
            acceptedAt: new Date(),
            confirmedAt: new Date(),
            idempotencyKey: input.idempotencyKey,
          })
          .returning();
        await tx.insert(serviceBookingEvents).values({ bookingId: b.id, fromStatus: null, toStatus: 'CONFIRMED', actorUserId: user.id, actorRole: 'CUSTOMER', metadata: { sessionId: s.id } });
        return b;
      });
      this.lifecycle.publish(row);
      this.emit({ ...s, booked: s.booked + input.guests });
      await this.lifecycle.notifyWorkspace(row, `New booking for ${s.title}`, `${row.customerSnapshot.name} · ${input.guests} seat${input.guests > 1 ? 's' : ''}`);
      return this.bookings.getForCustomer(user, row.id);
    } catch (error) {
      if (isUniqueViolation(error, 'service_bookings_customer_idempotency_uq')) {
        const [again] = await this.db.select().from(serviceBookings).where(and(eq(serviceBookings.customerId, user.id), eq(serviceBookings.idempotencyKey, input.idempotencyKey)));
        if (again) return this.bookings.getForCustomer(user, again.id);
      }
      throw error;
    }
  }

  // ── jobs ───────────────────────────────────────────────────────────────

  /**
   * One hour before a session: online sessions without a link alert the workspace (the link is mandatory), online
   * sessions with a link send it with the reminders, other sessions send their reminders if not sent yet.
   */
  async leadWork(): Promise<number> {
    const lead = Math.max(bookingsConfig.meetingLinkLeadMinutes, bookingsConfig.reminderLeadMinutes);
    const due = await this.db
      .select()
      .from(serviceSessions)
      .where(and(inArray(serviceSessions.status, BOOKABLE), lt(serviceSessions.startsAt, sql`now() + make_interval(mins => ${lead})`), gte(serviceSessions.startsAt, sql`now() - interval '30 minutes'`)));
    let handled = 0;
    for (const s of due) {
      if (s.serviceType === 'ONLINE' && !s.meetingLink) {
        const [claimed] = await this.db.update(serviceSessions).set({ meetingLinkAlertAt: new Date() }).where(and(eq(serviceSessions.id, s.id), isNull(serviceSessions.meetingLinkAlertAt))).returning({ id: serviceSessions.id });
        if (claimed) {
          await this.notifier.sendToWorkspace(s.orqspaceId, { type: 'SESSION_UPDATE', title: `Add the meeting link for ${s.title}`, body: 'Online sessions need their meeting link one hour before they start.', data: { sessionId: s.id } });
          handled++;
        }
      } else if ((s.serviceType === 'ONLINE' && !s.meetingLinkSentAt) || (s.serviceType !== 'ONLINE' && !s.remindersSentAt)) {
        await this.remind(s);
        handled++;
      }
    }
    return handled;
  }

  // ── helpers ────────────────────────────────────────────────────────────

  private async remind(s: SessionRow) {
    const participants = await this.db.select().from(serviceBookings).where(and(eq(serviceBookings.sessionId, s.id), inArray(serviceBookings.status, ['CONFIRMED', 'IN_PROGRESS'])));
    const now = new Date();
    for (const p of participants) {
      await this.notifier.send({
        userId: p.customerId,
        type: 'SESSION_UPDATE',
        title: s.serviceType === 'ONLINE' ? `Your link for ${s.title}` : `Reminder: ${s.title}`,
        body: s.serviceType === 'ONLINE' ? `Starts ${s.startsAt.toISOString()} — join at ${s.meetingLink}` : `Starts ${s.startsAt.toISOString()}`,
        data: { bookingId: p.id, sessionId: s.id },
      });
    }
    await this.db
      .update(serviceBookings)
      .set({ reminderSentAt: now, ...(s.serviceType === 'ONLINE' ? { meetingLinkSentAt: now } : {}) })
      .where(and(eq(serviceBookings.sessionId, s.id), inArray(serviceBookings.status, ['CONFIRMED', 'IN_PROGRESS'])));
    const [updated] = await this.db
      .update(serviceSessions)
      .set({ remindersSentAt: now, ...(s.serviceType === 'ONLINE' ? { meetingLinkSentAt: now } : {}) })
      .where(eq(serviceSessions.id, s.id))
      .returning();
    this.emit(updated);
    for (const p of participants) this.lifecycle.publish(p);
  }

  private async moveParticipants(sessionId: string, from: ('CONFIRMED' | 'IN_PROGRESS')[], to: 'IN_PROGRESS' | 'COMPLETED') {
    const rows = await this.db.select({ id: serviceBookings.id }).from(serviceBookings).where(and(eq(serviceBookings.sessionId, sessionId), inArray(serviceBookings.status, from)));
    for (const r of rows) await this.lifecycle.transition({ bookingId: r.id, to, actor: { userId: null, role: 'SYSTEM' }, metadata: { session: true } });
  }

  private async move(user: AuthUser, sessionId: string, from: ServiceSessionStatus[], to: ServiceSessionStatus, patch: Partial<SessionRow>): Promise<ServiceSessionType> {
    const s = await this.workspaceSession(user, sessionId);
    const actor = await this.access.assertCanManage(user, s.orqspaceId);
    const [updated] = await this.db
      .update(serviceSessions)
      .set({ ...patch, status: to, version: s.version + 1 })
      .where(and(eq(serviceSessions.id, s.id), eq(serviceSessions.version, s.version), inArray(serviceSessions.status, from)))
      .returning();
    if (!updated) throw new BadRequestException(`A ${s.status.toLowerCase()} session cannot be moved to ${to.toLowerCase()}`);
    await this.audit.record(this.db, { entityType: 'service_session', entityId: s.id, action: `session.${to.toLowerCase()}`, actorUserId: actor.userId, actorRole: actor.role, before: { status: s.status }, after: { status: to } });
    this.emit(updated);
    return this.toType(updated);
  }

  private emit(s: Pick<SessionRow, 'id' | 'orqspaceId' | 'status' | 'booked'>) {
    this.realtime?.publish({ event: 'session.updated', rooms: [room('orqspace', s.orqspaceId), room('session', s.id)], payload: { sessionId: s.id, status: s.status, booked: s.booked } });
  }

  private async find(sessionId: string): Promise<SessionRow | null> {
    const [row] = await this.db.select().from(serviceSessions).where(eq(serviceSessions.id, sessionId));
    return row ?? null;
  }

  private async workspaceSession(user: AuthUser, sessionId: string): Promise<SessionRow> {
    const s = await this.find(sessionId);
    if (!s) throw new NotFoundException('Session not found');
    await this.access.assertCanManage(user, s.orqspaceId);
    return s;
  }

  toType(s: SessionRow, now = new Date()): ServiceSessionType {
    const online = s.serviceType === 'ONLINE';
    const actions: string[] = [];
    if (s.status === 'DRAFT') actions.push('PUBLISH', 'CANCEL');
    if (s.status === 'PUBLISHED') actions.push('START_PREPARATION');
    if (['PUBLISHED', 'PREPARING'].includes(s.status)) {
      if (online) actions.push('ADD_MEETING_LINK');
      actions.push('SEND_REMINDERS', 'START', 'CANCEL');
    }
    if (s.status === 'LIVE') actions.push('COMPLETE');
    return {
      ...s,
      available: Math.max(0, s.capacity - s.booked),
      meetingLinkDueAt: online ? new Date(s.startsAt.getTime() - bookingsConfig.meetingLinkLeadMinutes * 60_000) : null,
      meetingLinkMissing: online && !s.meetingLink,
      actions,
      remainingMinutes: s.status === 'LIVE' ? Math.max(0, Math.ceil((s.endsAt.getTime() - now.getTime()) / 60_000)) : null,
    };
  }
}
