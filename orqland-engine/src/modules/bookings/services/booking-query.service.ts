import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { bookingsConfig } from '@/config/bookings.config';
import { fromPaise, toPaise } from '@/core/utils/money';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqspaces, serviceBookingEvents, serviceBookings, serviceOfferings, serviceSessions, type ActorRole } from '@/infrastructure/database/schema';
import { OrderTimingService } from '@/modules/orders/services/lifecycle/order-timing.service';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import type { OrqspaceBookingsFilterInput } from '../dto/inputs/booking.inputs';
import type { BookingEventType, BookingSummaryType, ServiceBookingPageType, ServiceBookingType } from '../dto/types/booking.type';
import { BOOKING_QUEUES, bookingQueueCondition, type BookingQueue } from '../helpers/booking-queues';
import { BOOKING_STATUS_TITLE, CONSULTING_LABELS, nextServiceStep, SESSION_TYPES, STEP_ACTION_LABEL } from '../helpers/booking-flows';
import { preparationOpensAt } from '../helpers/booking-availability';
import type { BookingRow } from './booking-lifecycle.service';

type Viewer = 'WORKSPACE' | 'CUSTOMER';

@Injectable()
export class BookingQueryService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly timing: OrderTimingService,
  ) {}

  async find(bookingId: string): Promise<BookingRow> {
    const [row] = await this.db.select().from(serviceBookings).where(eq(serviceBookings.id, bookingId));
    if (!row) throw new NotFoundException('Booking not found');
    return row;
  }

  async getForWorkspace(user: AuthUser, bookingId: string): Promise<ServiceBookingType> {
    const row = await this.find(bookingId);
    await this.access.assertCanManage(user, row.orqspaceId);
    return (await this.toTypes([row], 'WORKSPACE'))[0];
  }

  async getForCustomer(user: AuthUser, bookingId: string): Promise<ServiceBookingType> {
    const row = await this.find(bookingId);
    if (row.customerId !== user.id) throw new NotFoundException('Booking not found');
    return (await this.toTypes([row], 'CUSTOMER'))[0];
  }

  async listForWorkspace(user: AuthUser, f: OrqspaceBookingsFilterInput): Promise<ServiceBookingPageType> {
    await this.access.assertCanManage(user, f.orqspaceId);
    const conditions: SQL[] = [eq(serviceBookings.orqspaceId, f.orqspaceId)];
    const q = f.queue ? bookingQueueCondition(f.queue) : undefined;
    if (q) conditions.push(q);
    if (f.search?.trim()) {
      const term = `%${f.search.trim()}%`;
      conditions.push(or(ilike(serviceBookings.bookingNumber, term), ilike(serviceBookings.title, term), sql`${serviceBookings.customerSnapshot}->>'name' ILIKE ${term}`)!);
    }
    const where = and(...conditions);
    const [{ total }] = await this.db.select({ total: count() }).from(serviceBookings).where(where);
    const rows = await this.db
      .select()
      .from(serviceBookings)
      .where(where)
      .orderBy(...orderFor(f.queue))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    return { items: await this.toTypes(rows, 'WORKSPACE'), total, page: f.page, pageSize: f.pageSize };
  }

  async listForCustomer(user: AuthUser, page = 1, pageSize = 20): Promise<ServiceBookingPageType> {
    const where = eq(serviceBookings.customerId, user.id);
    const [{ total }] = await this.db.select({ total: count() }).from(serviceBookings).where(where);
    const rows = await this.db.select().from(serviceBookings).where(where).orderBy(desc(serviceBookings.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
    return { items: await this.toTypes(rows, 'CUSTOMER'), total, page, pageSize };
  }

  async summary(user: AuthUser, orqspaceId: string): Promise<BookingSummaryType> {
    await this.access.assertCanManage(user, orqspaceId);
    const tz = (await this.timing.settings(orqspaceId)).timezone;
    const monthStart = sql`(date_trunc('month', now() AT TIME ZONE ${tz}) AT TIME ZONE ${tz})`;
    const [row] = await this.db
      .select({
        sales: sql<string>`coalesce(sum(${serviceBookings.totalAmount}) FILTER (WHERE ${serviceBookings.status} = 'COMPLETED' AND ${serviceBookings.completedAt} >= ${monthStart}), 0)`,
        completed: sql<number>`count(*) FILTER (WHERE ${serviceBookings.status} = 'COMPLETED' AND ${serviceBookings.completedAt} >= ${monthStart})::int`,
      })
      .from(serviceBookings)
      .where(eq(serviceBookings.orqspaceId, orqspaceId));
    const tabs = await Promise.all(
      BOOKING_QUEUES.map(async (queue) => {
        const c = bookingQueueCondition(queue);
        const [{ n }] = await this.db.select({ n: count() }).from(serviceBookings).where(c ? and(eq(serviceBookings.orqspaceId, orqspaceId), c) : eq(serviceBookings.orqspaceId, orqspaceId));
        return { queue, count: n };
      }),
    );
    const tab = (q: BookingQueue) => tabs.find((t) => t.queue === q)!.count;
    return { totalSales: fromPaise(toPaise(row.sales)), completed: row.completed, ongoing: tab('ONGOING'), requests: tab('REQUESTS'), today: tab('TODAY'), tabs };
  }

  async events(bookingId: string): Promise<BookingEventType[]> {
    return this.db
      .select({
        id: serviceBookingEvents.id,
        fromStatus: serviceBookingEvents.fromStatus,
        toStatus: serviceBookingEvents.toStatus,
        actorRole: serviceBookingEvents.actorRole,
        reason: serviceBookingEvents.reason,
        createdAt: serviceBookingEvents.createdAt,
      })
      .from(serviceBookingEvents)
      .where(eq(serviceBookingEvents.bookingId, bookingId))
      .orderBy(asc(serviceBookingEvents.createdAt));
  }

  async toTypes(rows: BookingRow[], viewer: Viewer, now = new Date()): Promise<ServiceBookingType[]> {
    if (!rows.length) return [];
    const listingIds = [...new Set(rows.map((r) => r.listingId).filter((id): id is string => !!id))];
    const offerings = listingIds.length ? await this.db.select().from(serviceOfferings).where(inArray(serviceOfferings.listingId, listingIds)) : [];
    const supportHours = new Map(offerings.map((o) => [o.listingId, o.supportWindowHours]));
    const sessionIds = [...new Set(rows.map((r) => r.sessionId).filter((id): id is string => !!id))];
    const sessions = sessionIds.length ? await this.db.select({ id: serviceSessions.id, meetingLink: serviceSessions.meetingLink, serviceType: serviceSessions.serviceType }).from(serviceSessions).where(inArray(serviceSessions.id, sessionIds)) : [];
    const sessionById = new Map(sessions.map((s) => [s.id, s]));
    const spaceIds = [...new Set(rows.map((r) => r.orqspaceId))];
    const spaces = await this.db.select({ id: orqspaces.id, name: orqspaces.name }).from(orqspaces).where(inArray(orqspaces.id, spaceIds));
    const spaceName = new Map(spaces.map((s) => [s.id, s.name]));

    return rows.map((b) => {
      const startsAt = b.scheduledStart ?? b.requestedStart;
      const endsAt = b.scheduledEnd ?? (b.mode === 'REQUEST' ? b.requestedEnd : new Date(startsAt.getTime() + b.durationMinutes * 60_000));
      let remainingMinutes: number | null = null;
      let progress: number | null = null;
      if (b.status === 'IN_PROGRESS' && b.serviceStartedAt) {
        const end = b.serviceStartedAt.getTime() + b.durationMinutes * 60_000;
        remainingMinutes = Math.max(0, Math.ceil((end - now.getTime()) / 60_000));
        progress = Math.min(1, Math.max(0, (now.getTime() - b.serviceStartedAt.getTime()) / (b.durationMinutes * 60_000)));
      }
      const notStarted = ['CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING', 'ARRIVED'].includes(b.status);
      const delayMinutes = notStarted && now > startsAt ? Math.floor((now.getTime() - startsAt.getTime()) / 60_000) : 0;
      const next = SESSION_TYPES.includes(b.serviceType) ? null : nextServiceStep(b.serviceType, b.status);
      const nextLabel = next ? ((b.serviceType === 'CONSULTING' ? CONSULTING_LABELS[next] : undefined) ?? STEP_ACTION_LABEL[next] ?? null) : null;
      const session = b.sessionId ? sessionById.get(b.sessionId) : undefined;
      const prepOpens = next === 'PREPARING' ? preparationOpensAt(startsAt, bookingsConfig.leadMinutes) : null;
      return {
        ...b,
        statusTitle: b.status === 'READY' && b.customerArrivedAt ? 'Customer arrived' : BOOKING_STATUS_TITLE[b.status],
        navigationUrl: viewer === 'WORKSPACE' && b.serviceType === 'AT_CUSTOMER_LOCATION' ? navigationUrl(b.serviceAddress) : null,
        nextStepOpensAt: viewer === 'WORKSPACE' && prepOpens && prepOpens > now ? prepOpens : null,
        startsAt,
        endsAt,
        remainingMinutes,
        progress,
        delayMinutes,
        supportWindowEndsAt: b.completedAt ? new Date(b.completedAt.getTime() + (supportHours.get(b.listingId ?? '') ?? 24) * 3_600_000) : null,
        nextStep: viewer === 'WORKSPACE' ? next : null,
        nextStepLabel: viewer === 'WORKSPACE' ? nextLabel : null,
        actions: actionsFor(b, viewer, now),
        meetingLink: session?.meetingLink && (viewer === 'WORKSPACE' || b.meetingLinkSentAt) ? session.meetingLink : null,
        orqspaceName: spaceName.get(b.orqspaceId) ?? null,
      };
    });
  }
}

/** What the viewer can do next (drives the buttons on booking cards). */
export function actionsFor(b: BookingRow, viewer: Viewer, now = new Date()): string[] {
  const me: ActorRole = viewer === 'WORKSPACE' ? 'WORKSPACE' : 'CUSTOMER';
  const actions: string[] = [];
  const awaitingMe = b.status === 'TIME_PROPOSED' && b.proposedByRole !== null && (b.proposedByRole === 'CUSTOMER') !== (me === 'CUSTOMER');
  const session = b.mode === 'SESSION';
  if (viewer === 'WORKSPACE') {
    if (b.status === 'PENDING') actions.push('ACCEPT', 'REJECT');
    if (b.status === 'TIME_PROPOSED') actions.push('REJECT');
  }
  if (awaitingMe) actions.push('ACCEPT_PROPOSAL', 'DECLINE_PROPOSAL');
  if (!session && ['PENDING', 'TIME_PROPOSED', 'CONFIRMED'].includes(b.status) && b.proposalCount < bookingsConfig.maxProposals) actions.push('PROPOSE');
  if (viewer === 'CUSTOMER' && ['PENDING', 'TIME_PROPOSED', 'CONFIRMED'].includes(b.status)) actions.push('CANCEL');
  if (viewer === 'WORKSPACE' && ['PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING'].includes(b.status)) actions.push('CANCEL');
  const start = b.scheduledStart ?? b.requestedStart;
  if (viewer === 'WORKSPACE' && ['CONFIRMED', 'READY', 'ARRIVED'].includes(b.status) && now.getTime() >= start.getTime() + bookingsConfig.noShowGraceMinutes * 60_000) actions.push('NO_SHOW');
  // "Customer arrived" comes from the customer ("I'm here") and reaches the workspace as a notification / popup.
  if (viewer === 'CUSTOMER' && ['AT_PROVIDER_LOCATION', 'DINE_IN', 'CONSULTING'].includes(b.serviceType) && ['CONFIRMED', 'PREPARING', 'READY'].includes(b.status) && !b.customerArrivedAt) actions.push('ARRIVED');
  if (viewer === 'WORKSPACE' && b.serviceType === 'AT_CUSTOMER_LOCATION' && ['PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'TRAVELLING', 'ARRIVED'].includes(b.status)) actions.push('ASSIGN_STAFF');
  if (viewer === 'WORKSPACE' && b.paymentStatus === 'PENDING' && ['IN_PROGRESS', 'COMPLETED'].includes(b.status)) actions.push('MARK_PAID');
  return actions;
}

function orderFor(queue: BookingQueue | undefined) {
  const start = sql`coalesce(${serviceBookings.scheduledStart}, ${serviceBookings.requestedStart})`;
  if (queue === 'COMPLETED' || queue === 'CANCELLED') return [desc(serviceBookings.updatedAt)];
  if (!queue || queue === 'ALL') {
    // What needs the workspace first: requests and proposals, then services under way, then the next confirmed ones.
    const rank = sql`CASE WHEN ${serviceBookings.status} IN ('PENDING', 'TIME_PROPOSED') THEN 0 WHEN ${serviceBookings.status} IN ('PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS') THEN 1 WHEN ${serviceBookings.status} = 'CONFIRMED' THEN 2 ELSE 3 END`;
    return [asc(rank), asc(start)];
  }
  return [asc(start)];
}

/** Google Maps directions to the service address (coordinates when known, else the written address). */
export function navigationUrl(a: BookingRow['serviceAddress']): string | null {
  if (!a) return null;
  if (a.latitude !== null && a.latitude !== undefined && a.longitude !== null && a.longitude !== undefined) {
    return `https://www.google.com/maps/dir/?api=1&destination=${a.latitude},${a.longitude}`;
  }
  const text = [a.doorNo, a.street, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');
  return text ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(text)}` : null;
}
