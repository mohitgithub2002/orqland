import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { serviceBookingEvents, serviceBookings, serviceSessions, serviceSlots, type ActorRole, type ServiceBookingStatus } from '@/infrastructure/database/schema';
import type { DbExecutor, DbTx } from '@/core/utils/db-executor';
import { DeliveryNotifierService } from '@/modules/delivery/services/notifications/delivery-notifier.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { room } from '@/modules/realtime/realtime.types';
import { canBookingTransition, HOLDING_STATUSES } from '../helpers/booking-flows';

export type BookingRow = typeof serviceBookings.$inferSelect;

export interface BookingActor {
  userId: string | null;
  role: ActorRole;
}

export interface BookingTransition {
  bookingId: string;
  to: ServiceBookingStatus;
  actor: BookingActor;
  reason?: string | null;
  from?: ServiceBookingStatus[];
  patch?: Partial<BookingRow>;
  metadata?: Record<string, unknown>;
}

const REASON_REQUIRED: ServiceBookingStatus[] = ['REJECTED', 'CANCELLED'];

/** The single place where a service booking changes status: history, capacity, realtime and notifications. */
@Injectable()
export class BookingLifecycleService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly notifier: DeliveryNotifierService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  async lock(tx: DbTx, bookingId: string): Promise<BookingRow> {
    const [row] = await tx.select().from(serviceBookings).where(eq(serviceBookings.id, bookingId)).for('update');
    if (!row) throw new NotFoundException('Booking not found');
    return row;
  }

  async transition(req: BookingTransition, exec: DbExecutor = this.db): Promise<BookingRow> {
    const updated = await exec.transaction(async (tx) => {
      const booking = await this.lock(tx, req.bookingId);
      const from = booking.status;
      if (req.from && !req.from.includes(from)) throw new ConflictException({ code: 'BOOKING_STATUS_CHANGED', message: `The booking is ${from.toLowerCase().replace(/_/g, ' ')}` });
      if (from !== req.to || req.to === 'TIME_PROPOSED') {
        if (!canBookingTransition(booking.serviceType, from, req.to, req.actor.role)) {
          throw new BadRequestException({ code: 'INVALID_BOOKING_TRANSITION', message: `Cannot move the booking from ${from} to ${req.to}` });
        }
      }
      if (REASON_REQUIRED.includes(req.to) && !req.reason?.trim()) throw new BadRequestException('A reason is required');

      const [row] = await tx
        .update(serviceBookings)
        .set({ ...this.patchFor(req), ...(req.patch ?? {}), status: req.to, version: booking.version + 1 })
        .where(and(eq(serviceBookings.id, booking.id), eq(serviceBookings.version, booking.version)))
        .returning();
      if (!row) throw new ConflictException({ code: 'BOOKING_CHANGED', message: 'The booking was updated, retry' });

      if (HOLDING_STATUSES.includes(from) && !HOLDING_STATUSES.includes(req.to)) await this.releaseCapacity(tx, booking);
      if (from !== req.to || req.to === 'TIME_PROPOSED') {
        await tx.insert(serviceBookingEvents).values({
          bookingId: booking.id,
          fromStatus: from,
          toStatus: req.to,
          actorUserId: req.actor.userId,
          actorRole: req.actor.role,
          reason: req.reason ?? null,
          metadata: req.metadata ?? null,
        });
      }
      return row;
    });
    this.publish(updated);
    return updated;
  }

  /** Frees the guests' places in the slot / session (cancelled, rejected, expired, no-show, completed). */
  async releaseCapacity(tx: DbTx, booking: Pick<BookingRow, 'slotId' | 'sessionId' | 'guests'>) {
    if (booking.slotId) {
      await tx.update(serviceSlots).set({ booked: sql`greatest(${serviceSlots.booked} - ${booking.guests}, 0)` }).where(eq(serviceSlots.id, booking.slotId));
    }
    if (booking.sessionId) {
      await tx.update(serviceSessions).set({ booked: sql`greatest(${serviceSessions.booked} - ${booking.guests}, 0)` }).where(eq(serviceSessions.id, booking.sessionId));
    }
  }

  /** Atomically takes `guests` places in a slot; false when it is full or closed. */
  async reserveSlot(tx: DbTx, slotId: string, guests: number): Promise<boolean> {
    const rows = await tx
      .update(serviceSlots)
      .set({ booked: sql`${serviceSlots.booked} + ${guests}` })
      .where(and(eq(serviceSlots.id, slotId), eq(serviceSlots.status, 'OPEN'), sql`${serviceSlots.booked} + ${guests} <= ${serviceSlots.capacity}`))
      .returning({ id: serviceSlots.id });
    return rows.length === 1;
  }

  publish(b: Pick<BookingRow, 'id' | 'orqspaceId' | 'customerId' | 'status' | 'sessionId'>) {
    const rooms = [room('orqspace', b.orqspaceId), room('booking', b.id), room('user', b.customerId)];
    if (b.sessionId) rooms.push(room('session', b.sessionId));
    this.realtime?.publish({ event: 'booking.updated', rooms, payload: { bookingId: b.id, orqspaceId: b.orqspaceId, status: b.status } });
  }

  notifyCustomer(b: Pick<BookingRow, 'id' | 'customerId' | 'bookingNumber' | 'title'>, title: string, body: string) {
    return this.notifier.send({ userId: b.customerId, type: 'BOOKING_UPDATE', title, body, data: { bookingId: b.id } });
  }

  notifyWorkspace(b: Pick<BookingRow, 'id' | 'orqspaceId'>, title: string, body: string) {
    return this.notifier.sendToWorkspace(b.orqspaceId, { type: 'BOOKING_UPDATE', title, body, data: { bookingId: b.id } });
  }

  private patchFor(req: BookingTransition): Partial<BookingRow> {
    const now = new Date();
    switch (req.to) {
      case 'CONFIRMED':
        return { confirmedAt: now };
      case 'PREPARING':
        return { preparationStartedAt: now };
      case 'READY':
        return { readyAt: now };
      case 'TRAVELLING':
        return { travelStartedAt: now };
      case 'ARRIVED':
        return { arrivedAt: now };
      case 'IN_PROGRESS':
        return { serviceStartedAt: now };
      case 'COMPLETED':
        return { completedAt: now };
      case 'REJECTED':
        return { rejectedAt: now, rejectionReason: req.reason ?? null };
      case 'CANCELLED':
        return { cancelledAt: now, cancellationReason: req.reason ?? null, cancelledByRole: req.actor.role };
      default:
        return {};
    }
  }
}
