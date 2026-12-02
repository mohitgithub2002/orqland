import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { bookingsConfig } from '@/config/bookings.config';
import { isUniqueViolation } from '@/core/utils/db-executor';
import { fromPaise, toPaise } from '@/core/utils/money';
import { generateBookingNumber } from '@/core/utils/public-codes';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqspaceDeliverySettings, orqUserAddresses, orqUsers, serviceBookingEvents, serviceBookings, serviceSlots, type ActorRole, type AddressSnapshot, type ServiceBookingStatus } from '@/infrastructure/database/schema';
import { toLatLng } from '@/modules/maps/geo';
import { RouteEstimatorService } from '@/modules/maps/route-estimator.service';
import { ORDERABLE_LISTING_STATUSES } from '@/modules/orders/helpers/orderable';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import type {
  AssignBookingStaffInput,
  BookingActionInput,
  BookingReasonInput,
  BookServiceInput,
  CompleteBookingInput,
  ProposeBookingTimeInput,
  RespondToProposalInput,
  StartBookingPreparationInput,
} from '../dto/inputs/booking.inputs';
import type { ServiceBookingType } from '../dto/types/booking.type';
import { preparationOpensAt } from '../helpers/booking-availability';
import { APPOINTMENT_TYPES, nextServiceStep, SESSION_TYPES } from '../helpers/booking-flows';
import { BookingLifecycleService, type BookingRow } from './booking-lifecycle.service';
import { BookingQueryService } from './booking-query.service';
import { ServiceOfferingsService } from './service-offerings.service';

const fmt = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

/**
 * Service appointments (PDF "SERVICE" 1–4): predefined slot bookings and instant / customer-requested bookings with
 * "Accept / Propose new date & time / Reject" and "Customer accepts / proposes another time", customer reschedule
 * requests on confirmed bookings (workspace accepts / declines), and the service steps per type.
 */
@Injectable()
export class ServiceBookingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly query: BookingQueryService,
    private readonly offerings: ServiceOfferingsService,
    private readonly routes: RouteEstimatorService,
  ) {}

  // ── customer ───────────────────────────────────────────────────────────

  async book(user: AuthUser, input: BookServiceInput): Promise<ServiceBookingType> {
    const replay = await this.byKey(user.id, input.idempotencyKey);
    if (replay) return this.query.getForCustomer(user, replay.id);

    const listing = await this.offerings.serviceListing(input.listingId);
    if (!listing.isPublic || !ORDERABLE_LISTING_STATUSES.includes(listing.status)) throw new BadRequestException('This service is not available');
    if (listing.ownerId === user.id) throw new BadRequestException('You cannot book your own service');
    const offering = await this.offerings.offering(listing.id);
    if (!offering?.isActive) throw new BadRequestException('This service is not taking bookings');
    if (!APPOINTMENT_TYPES.includes(offering.serviceType)) throw new BadRequestException('Events, workshops and online sessions are booked by session');
    const dineIn = offering.serviceType === 'DINE_IN';
    if (input.guests > offering.maxGuests) {
      throw new BadRequestException(dineIn ? `Up to ${offering.maxGuests} seat${offering.maxGuests === 1 ? '' : 's'} per booking` : `Up to ${offering.maxGuests} ${offering.maxGuests === 1 ? 'person' : 'people'} per booking`);
    }
    if (dineIn && !input.slotId) throw new BadRequestException('Choose a time slot and the number of seats');

    let start: Date;
    let end: Date;
    let slot: typeof serviceSlots.$inferSelect | undefined;
    if (input.slotId) {
      if (!offering.allowSlotBooking) throw new BadRequestException('This service takes requests, not slot bookings');
      [slot] = await this.db.select().from(serviceSlots).where(eq(serviceSlots.id, input.slotId));
      if (!slot || slot.listingId !== listing.id) throw new NotFoundException('Slot not found');
      start = slot.startsAt;
      end = slot.endsAt;
    } else {
      if (!offering.allowRequests) throw new BadRequestException('Choose one of the available slots');
      if (!input.requestedStart) throw new BadRequestException('Choose a slot or the date and time you would like');
      start = input.requestedStart;
      end = input.requestedEnd ?? new Date(start.getTime() + offering.durationMinutes * 60_000);
      if (end <= start) throw new BadRequestException('The end of the requested time must be after its start');
      if (end.getTime() - start.getTime() > 24 * 3_600_000) throw new BadRequestException('A requested time window can be at most 24 hours');
    }
    this.assertBookableTime(start);
    if (!slot) await this.offerings.assertTimeFree(listing.id, offering.serviceType, { start, end });

    const customer = await this.customerSnapshot(user.id);
    const place = await this.serviceAddress(user.id, listing.orqspaceId, offering.serviceType, input.addressId);
    if (offering.serviceType === 'AT_CUSTOMER_LOCATION' && offering.serviceRadiusKm && place.distanceKm !== null && place.distanceKm > Number(offering.serviceRadiusKm)) {
      throw new BadRequestException(`This provider travels up to ${Number(offering.serviceRadiusKm)} km; your address is about ${place.distanceKm} km away`);
    }
    const unit = toPaise(await this.offerings.unitPrice(listing));
    const total = offering.priceUnit === 'PER_PERSON' ? unit * input.guests : unit;
    // Dine-in works like seat booking: seats in a published slot are confirmed straight away (no workspace approval).
    const instant = dineIn && !!slot;
    const status: ServiceBookingStatus = instant ? 'CONFIRMED' : 'PENDING';
    const confirmed = instant ? { scheduledStart: start, scheduledEnd: end, acceptedAt: new Date(), confirmedAt: new Date() } : {};

    try {
      const created = await this.db.transaction(async (tx) => {
        if (slot && !(await this.lifecycle.reserveSlot(tx, slot.id, input.guests))) {
          throw new ConflictException({ code: 'SLOT_FULL', message: dineIn ? 'Not enough seats left in that slot — choose fewer seats or another time' : 'That slot has just been taken — choose another one' });
        }
        const [row] = await tx
          .insert(serviceBookings)
          .values({
            bookingNumber: generateBookingNumber(),
            orqspaceId: listing.orqspaceId,
            listingId: listing.id,
            customerId: user.id,
            slotId: slot?.id ?? null,
            serviceType: offering.serviceType,
            mode: slot ? 'SLOT' : 'REQUEST',
            status,
            title: listing.title,
            imageUrl: listing.images?.[0] ?? null,
            durationMinutes: offering.durationMinutes,
            guests: input.guests,
            priceUnit: offering.priceUnit,
            unitPrice: fromPaise(unit),
            totalAmount: fromPaise(total),
            paymentMethod: input.paymentMethod,
            customerSnapshot: customer,
            serviceAddress: place.address,
            distanceKm: place.distanceKm?.toFixed(2) ?? null,
            travelMinutes: place.travelMinutes,
            customerNote: input.note ?? null,
            requestedStart: start,
            requestedEnd: end,
            idempotencyKey: input.idempotencyKey,
            ...confirmed,
          })
          .returning();
        await tx.insert(serviceBookingEvents).values({ bookingId: row.id, fromStatus: null, toStatus: status, actorUserId: user.id, actorRole: 'CUSTOMER', metadata: { mode: row.mode } });
        return row;
      });
      this.lifecycle.publish(created);
      await this.lifecycle.notifyWorkspace(
        created,
        created.mode === 'SLOT' ? `New booking ${created.bookingNumber}` : `${customer.name} requested ${created.title}`,
        `${created.title} · ${fmt(start)} · ${input.guests} ${dineIn ? (input.guests === 1 ? 'seat' : 'seats') : input.guests === 1 ? 'person' : 'people'}`,
      );
      if (instant) await this.lifecycle.notifyCustomer(created, `${created.title} confirmed`, `${input.guests} seat${input.guests === 1 ? '' : 's'} booked for ${fmt(start)}`);
      return this.query.getForCustomer(user, created.id);
    } catch (error) {
      if (isUniqueViolation(error, 'service_bookings_customer_idempotency_uq')) {
        const again = await this.byKey(user.id, input.idempotencyKey);
        if (again) return this.query.getForCustomer(user, again.id);
      }
      throw error;
    }
  }

  async cancelByCustomer(user: AuthUser, input: BookingReasonInput) {
    const b = await this.customerBooking(user, input.bookingId);
    const updated = await this.lifecycle.transition({ bookingId: b.id, to: 'CANCELLED', actor: { userId: user.id, role: 'CUSTOMER' }, reason: input.reason, patch: refundPatch(b) });
    await this.lifecycle.notifyWorkspace(updated, `Booking ${b.bookingNumber} cancelled by the customer`, input.reason);
    return this.query.getForCustomer(user, b.id);
  }

  /** "Customer arrived (info)" — the customer taps "I'm here" (the workspace can record it too). */
  async customerArrived(user: AuthUser, input: BookingActionInput) {
    const b = await this.customerBooking(user, input.bookingId);
    await this.recordArrival(b, { userId: user.id, role: 'CUSTOMER' });
    return this.query.getForCustomer(user, b.id);
  }

  // ── both sides: proposals ─────────────────────────────────────────────

  /**
   * "Req time change" by the workspace, or "propose another time" / reschedule request by the customer. Allowed on
   * pending and confirmed bookings; the other side accepts or declines (a decline returns to the previous status).
   */
  async propose(user: AuthUser, input: ProposeBookingTimeInput, side: 'WORKSPACE' | 'CUSTOMER') {
    const b = side === 'CUSTOMER' ? await this.customerBooking(user, input.bookingId) : await this.workspaceBooking(user, input.bookingId);
    const role: ActorRole = side === 'CUSTOMER' ? 'CUSTOMER' : (await this.access.assertCanManage(user, b.orqspaceId)).role;
    if (b.mode === 'SESSION') throw new BadRequestException('Session seats cannot be moved to another time');
    if (b.proposalCount >= bookingsConfig.maxProposals) throw new BadRequestException('Too many time changes — accept, decline or cancel the booking');

    let start = input.start;
    let end = input.end;
    let slotId: string | null = null;
    if (input.slotId) {
      const [slot] = await this.db.select().from(serviceSlots).where(eq(serviceSlots.id, input.slotId));
      if (!slot || slot.listingId !== b.listingId || slot.status !== 'OPEN') throw new BadRequestException('That slot is not available');
      if (slot.booked + b.guests > slot.capacity && slot.id !== b.slotId) throw new BadRequestException('That slot is full');
      start = slot.startsAt;
      end = slot.endsAt;
      slotId = slot.id;
    }
    if (!start) throw new BadRequestException('Choose the new date and time');
    end ??= new Date(start.getTime() + b.durationMinutes * 60_000);
    if (end <= start) throw new BadRequestException('The end must be after the start');
    this.assertBookableTime(start);
    await this.offerings.assertTimeFree(b.listingId, b.serviceType, { start, end }, b.id);

    const updated = await this.lifecycle.transition({
      bookingId: b.id,
      to: 'TIME_PROPOSED',
      from: ['PENDING', 'TIME_PROPOSED', 'CONFIRMED'],
      actor: { userId: user.id, role },
      reason: input.note ?? null,
      patch: {
        proposedStart: start,
        proposedEnd: end,
        proposedSlotId: slotId,
        proposedByRole: role === 'PLATFORM_ADMIN' ? 'WORKSPACE' : role,
        proposalNote: input.note ?? null,
        proposalStatus: 'PENDING',
        proposedAt: new Date(),
        proposalCount: b.proposalCount + 1,
        statusBeforeProposal: b.status === 'TIME_PROPOSED' ? b.statusBeforeProposal : b.status,
      },
      metadata: { proposedStart: start.toISOString(), proposedEnd: end.toISOString(), by: side },
    });
    if (side === 'WORKSPACE') await this.lifecycle.notifyCustomer(updated, `New time proposed for ${b.title}`, `${fmt(start)} — accept it or suggest another time`);
    else await this.lifecycle.notifyWorkspace(updated, `${b.customerSnapshot.name} asked to change ${b.bookingNumber}`, `New time: ${fmt(start)}${input.note ? ` — ${input.note}` : ''}`);
    return side === 'CUSTOMER' ? this.query.getForCustomer(user, b.id) : this.query.getForWorkspace(user, b.id);
  }

  /** The side that did not propose accepts (→ confirmed at the new time) or declines (→ previous status). */
  async respond(user: AuthUser, input: RespondToProposalInput, side: 'WORKSPACE' | 'CUSTOMER') {
    const b = side === 'CUSTOMER' ? await this.customerBooking(user, input.bookingId) : await this.workspaceBooking(user, input.bookingId);
    const role: ActorRole = side === 'CUSTOMER' ? 'CUSTOMER' : (await this.access.assertCanManage(user, b.orqspaceId)).role;
    if (b.status !== 'TIME_PROPOSED' || b.proposalStatus !== 'PENDING') throw new BadRequestException('There is no time change to answer');
    if ((b.proposedByRole === 'CUSTOMER') === (side === 'CUSTOMER')) throw new BadRequestException('Waiting for the other side to answer your proposal');
    const actor = { userId: user.id, role };

    if (input.accept) {
      const updated = await this.db.transaction(async (tx) => {
        const locked = await this.lifecycle.lock(tx, b.id);
        let slotId = locked.slotId;
        if (locked.proposedSlotId && locked.proposedSlotId !== locked.slotId) {
          if (!(await this.lifecycle.reserveSlot(tx, locked.proposedSlotId, locked.guests))) throw new ConflictException('The proposed slot is no longer available');
          await this.lifecycle.releaseCapacity(tx, { slotId: locked.slotId, sessionId: null, guests: locked.guests });
          slotId = locked.proposedSlotId;
        } else if (!locked.proposedSlotId && locked.slotId) {
          // Moved to a free time outside the published slots: release the old slot.
          await this.lifecycle.releaseCapacity(tx, { slotId: locked.slotId, sessionId: null, guests: locked.guests });
          slotId = null;
        }
        return this.lifecycle.transition(
          {
            bookingId: b.id,
            to: 'CONFIRMED',
            actor,
            reason: input.note ?? null,
            patch: {
              slotId,
              scheduledStart: locked.proposedStart,
              scheduledEnd: locked.proposedEnd,
              proposalStatus: 'ACCEPTED',
              acceptedAt: locked.acceptedAt ?? new Date(),
              statusBeforeProposal: null,
            },
            metadata: { proposalAccepted: true },
          },
          tx,
        );
      });
      const when = fmt(updated.scheduledStart!);
      if (side === 'CUSTOMER') await this.lifecycle.notifyWorkspace(updated, `${b.bookingNumber} confirmed`, `The customer accepted ${when}`);
      else await this.lifecycle.notifyCustomer(updated, `${b.title} confirmed`, `Booked for ${when}`);
    } else {
      const back: ServiceBookingStatus = b.statusBeforeProposal === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING';
      const updated = await this.lifecycle.transition({
        bookingId: b.id,
        to: back,
        actor,
        reason: input.note ?? 'Proposed time declined',
        patch: { proposalStatus: 'DECLINED', statusBeforeProposal: null },
        metadata: { proposalDeclined: true },
      });
      if (side === 'CUSTOMER') await this.lifecycle.notifyWorkspace(updated, `The customer declined the new time for ${b.bookingNumber}`, input.note ?? 'Propose another time or cancel the booking');
      else await this.lifecycle.notifyCustomer(updated, `New time for ${b.title} declined`, input.note ?? 'Your booking keeps its original time');
    }
    return side === 'CUSTOMER' ? this.query.getForCustomer(user, b.id) : this.query.getForWorkspace(user, b.id);
  }

  // ── workspace ──────────────────────────────────────────────────────────

  async accept(user: AuthUser, input: BookingActionInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    const end = b.mode === 'SLOT' ? b.requestedEnd : new Date(b.requestedStart.getTime() + b.durationMinutes * 60_000);
    await this.offerings.assertTimeFree(b.listingId, b.serviceType, { start: b.requestedStart, end }, b.id);
    const updated = await this.lifecycle.transition({
      bookingId: b.id,
      to: 'CONFIRMED',
      from: ['PENDING'],
      actor: { userId: actor.userId, role: actor.role },
      reason: input.note ?? null,
      patch: { acceptedAt: new Date(), scheduledStart: b.requestedStart, scheduledEnd: end },
    });
    await this.lifecycle.notifyCustomer(updated, `${b.title} confirmed`, `Booked for ${fmt(b.requestedStart)} with ${actor.orqspace.name}`);
    return this.query.getForWorkspace(user, b.id);
  }

  async reject(user: AuthUser, input: BookingReasonInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    const updated = await this.lifecycle.transition({ bookingId: b.id, to: 'REJECTED', actor: { userId: actor.userId, role: actor.role }, reason: input.reason, patch: refundPatch(b) });
    await this.lifecycle.notifyCustomer(updated, `${b.title} was declined`, input.reason);
    return this.query.getForWorkspace(user, b.id);
  }

  async cancelByWorkspace(user: AuthUser, input: BookingReasonInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    const updated = await this.lifecycle.transition({ bookingId: b.id, to: 'CANCELLED', actor: { userId: actor.userId, role: actor.role }, reason: input.reason, patch: refundPatch(b) });
    await this.lifecycle.notifyCustomer(updated, `${b.title} was cancelled`, input.reason);
    return this.query.getForWorkspace(user, b.id);
  }

  /**
   * At the customer's location: the workspace names the person who goes to the customer (name and phone only — no GPS
   * tracking of that person). The customer is told who is coming.
   */
  async assignStaff(user: AuthUser, input: AssignBookingStaffInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    if (b.serviceType !== 'AT_CUSTOMER_LOCATION') throw new BadRequestException('Only services at the customer’s location have a person assigned');
    if (!['PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'TRAVELLING', 'ARRIVED'].includes(b.status)) throw new BadRequestException('This booking can no longer be changed');
    const name = input.name.trim();
    const phone = input.phone.trim();
    const changed = b.assignedStaffName !== null;
    const [updated] = await this.db
      .update(serviceBookings)
      .set({ assignedStaffName: name, assignedStaffPhone: phone, staffAssignedAt: new Date(), version: b.version + 1 })
      .where(eq(serviceBookings.id, b.id))
      .returning();
    await this.db.insert(serviceBookingEvents).values({
      bookingId: b.id,
      fromStatus: b.status,
      toStatus: b.status,
      actorUserId: actor.userId,
      actorRole: actor.role,
      reason: `${changed ? 'Changed' : 'Assigned'} ${name}`,
      metadata: { staffAssigned: true },
    });
    this.lifecycle.publish(updated);
    if (['CONFIRMED', 'PREPARING', 'TRAVELLING', 'ARRIVED'].includes(b.status)) {
      await this.lifecycle.notifyCustomer(updated, `${name} will come for ${b.title}`, `From ${actor.orqspace.name} · ${phone}`);
    }
    return this.query.getForWorkspace(user, b.id);
  }

  startPreparation(user: AuthUser, input: StartBookingPreparationInput) {
    return this.step(user, input.bookingId, 'PREPARING', { preparationMinutes: input.preparationMinutes ?? null });
  }

  markReady(user: AuthUser, input: BookingActionInput) {
    return this.step(user, input.bookingId, 'READY');
  }

  startTravel(user: AuthUser, input: BookingActionInput) {
    return this.step(user, input.bookingId, 'TRAVELLING');
  }

  arrivedAtCustomer(user: AuthUser, input: BookingActionInput) {
    return this.step(user, input.bookingId, 'ARRIVED');
  }

  startService(user: AuthUser, input: BookingActionInput) {
    return this.step(user, input.bookingId, 'IN_PROGRESS');
  }

  completeService(user: AuthUser, input: CompleteBookingInput) {
    return this.step(user, input.bookingId, 'COMPLETED', input.paymentCollected ? { paymentStatus: 'PAID' } : {}, input.note);
  }

  async markNoShow(user: AuthUser, input: BookingActionInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    const start = b.scheduledStart ?? b.requestedStart;
    if (Date.now() < start.getTime() + bookingsConfig.noShowGraceMinutes * 60_000) throw new BadRequestException(`Wait ${bookingsConfig.noShowGraceMinutes} minutes after the start time before marking a no-show`);
    const updated = await this.lifecycle.transition({ bookingId: b.id, to: 'NO_SHOW', actor: { userId: actor.userId, role: actor.role }, reason: input.note ?? 'Customer did not arrive' });
    await this.lifecycle.notifyCustomer(updated, `Missed booking: ${b.title}`, 'The provider marked the booking as a no-show');
    return this.query.getForWorkspace(user, b.id);
  }

  async workspaceCustomerArrived(user: AuthUser, input: BookingActionInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    await this.recordArrival(b, { userId: actor.userId, role: actor.role });
    return this.query.getForWorkspace(user, b.id);
  }

  async markPaid(user: AuthUser, input: BookingActionInput) {
    const b = await this.workspaceBooking(user, input.bookingId);
    await this.access.assertCanManage(user, b.orqspaceId);
    if (b.paymentStatus !== 'PENDING') throw new BadRequestException('This booking is already settled');
    const [updated] = await this.db.update(serviceBookings).set({ paymentStatus: 'PAID' }).where(eq(serviceBookings.id, b.id)).returning();
    this.lifecycle.publish(updated);
    return this.query.getForWorkspace(user, b.id);
  }

  // ── helpers ────────────────────────────────────────────────────────────

  /** One service step for this booking's type (e.g. a dine-in booking has no preparation). */
  private async step(user: AuthUser, bookingId: string, to: ServiceBookingStatus, patch: Partial<BookingRow> = {}, note?: string) {
    const b = await this.workspaceBooking(user, bookingId);
    const actor = await this.access.assertCanManage(user, b.orqspaceId);
    if (SESSION_TYPES.includes(b.serviceType)) throw new BadRequestException('Session bookings follow the session — start or complete the session instead');
    if (nextServiceStep(b.serviceType, b.status) !== to) {
      throw new BadRequestException({ code: 'INVALID_BOOKING_STEP', message: `A ${b.serviceType.toLowerCase().replace(/_/g, ' ')} booking that is ${b.status.toLowerCase().replace(/_/g, ' ')} cannot move to ${to.toLowerCase().replace(/_/g, ' ')}` });
    }
    if (to === 'PREPARING') {
      const opens = preparationOpensAt(b.scheduledStart ?? b.requestedStart, bookingsConfig.leadMinutes);
      if (Date.now() < opens.getTime()) {
        throw new BadRequestException({ code: 'PREPARATION_NOT_OPEN', message: `Preparation can start from ${bookingsConfig.leadMinutes} minutes before the booking`, opensAt: opens.toISOString() });
      }
    }
    if (to === 'TRAVELLING' && !b.assignedStaffName) throw new BadRequestException('Assign the person who will go to the customer first');
    const updated = await this.lifecycle.transition({ bookingId: b.id, to, actor: { userId: actor.userId, role: actor.role }, reason: note ?? null, patch });
    const staff = b.assignedStaffName ? `${b.assignedStaffName}${b.assignedStaffPhone ? ` (${b.assignedStaffPhone})` : ''}` : actor.orqspace.name;
    const message: Partial<Record<ServiceBookingStatus, [string, string]>> = {
      READY: [`${b.title} is ready for you`, `${actor.orqspace.name} is ready — head over when you can`],
      TRAVELLING: [`${staff} is on the way`, `${b.title}${b.travelMinutes ? ` · about ${b.travelMinutes} min` : ''}`],
      ARRIVED: [`${b.assignedStaffName ?? actor.orqspace.name} has arrived`, b.title],
      IN_PROGRESS: [`${b.title} has started`, `About ${b.durationMinutes} min`],
      COMPLETED: [`${b.title} completed`, 'Thank you! Raise an issue from your booking if anything was not right.'],
    };
    const m = message[to];
    if (m) await this.lifecycle.notifyCustomer(updated, m[0], m[1]);
    return this.query.getForWorkspace(user, b.id);
  }

  private async recordArrival(b: BookingRow, actor: { userId: string | null; role: ActorRole }) {
    if (!['AT_PROVIDER_LOCATION', 'DINE_IN', 'CONSULTING'].includes(b.serviceType)) throw new BadRequestException('For this booking the provider comes to you');
    if (!['CONFIRMED', 'PREPARING', 'READY'].includes(b.status)) throw new BadRequestException('This booking is not waiting for the customer');
    if (b.customerArrivedAt) return;
    const [updated] = await this.db.update(serviceBookings).set({ customerArrivedAt: new Date() }).where(eq(serviceBookings.id, b.id)).returning();
    this.lifecycle.publish(updated);
    if (actor.role === 'CUSTOMER') await this.lifecycle.notifyWorkspace(updated, `${b.customerSnapshot.name} has arrived`, `${b.bookingNumber} · ${b.title}`);
  }

  private assertBookableTime(start: Date) {
    const minutesAhead = (start.getTime() - Date.now()) / 60_000;
    if (minutesAhead < bookingsConfig.minNoticeMinutes) throw new BadRequestException(`Choose a time at least ${bookingsConfig.minNoticeMinutes} minutes from now`);
    if (minutesAhead > bookingsConfig.maxAdvanceDays * 1440) throw new BadRequestException(`Bookings can be made up to ${bookingsConfig.maxAdvanceDays} days ahead`);
  }

  private async customerBooking(user: AuthUser, bookingId: string) {
    const b = await this.query.find(bookingId);
    if (b.customerId !== user.id) throw new NotFoundException('Booking not found');
    return b;
  }

  private async workspaceBooking(user: AuthUser, bookingId: string) {
    const b = await this.query.find(bookingId);
    await this.access.assertCanManage(user, b.orqspaceId);
    return b;
  }

  private async byKey(customerId: string, key: string) {
    const [row] = await this.db.select().from(serviceBookings).where(and(eq(serviceBookings.customerId, customerId), eq(serviceBookings.idempotencyKey, key)));
    return row ?? null;
  }

  private async customerSnapshot(userId: string) {
    const [u] = await this.db.select().from(orqUsers).where(eq(orqUsers.id, userId));
    if (!u) throw new NotFoundException('User not found');
    return { name: u.displayName || [u.fname, u.lname].filter(Boolean).join(' ') || u.orqUserId, phone: u.phone, email: u.email, orqUserId: u.orqUserId };
  }

  /** Where the service happens: the customer's address for at-customer services, otherwise the workspace's location. */
  private async serviceAddress(userId: string, orqspaceId: string, type: string, addressId: string | undefined) {
    const [settings] = await this.db.select().from(orqspaceDeliverySettings).where(eq(orqspaceDeliverySettings.orqspaceId, orqspaceId));
    if (type !== 'AT_CUSTOMER_LOCATION') return { address: settings?.pickupAddress ?? null, distanceKm: null as number | null, travelMinutes: null as number | null };
    if (!addressId) throw new BadRequestException('Choose the address where the service should happen');
    const [a] = await this.db.select().from(orqUserAddresses).where(and(eq(orqUserAddresses.id, addressId), eq(orqUserAddresses.userId, userId)));
    if (!a) throw new NotFoundException('Address not found');
    const address: AddressSnapshot = {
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
    const from = toLatLng(settings?.pickupLat, settings?.pickupLng);
    const to = toLatLng(address.latitude, address.longitude);
    const route = from && to ? await this.routes.estimate(from, to, { roadFactor: settings ? Number(settings.roadDistanceFactor) : undefined }) : null;
    return { address, distanceKm: route?.distanceKm ?? null, travelMinutes: route?.durationMinutes ?? null };
  }
}

function refundPatch(b: BookingRow): Partial<BookingRow> {
  return b.paymentStatus === 'PAID' ? { paymentStatus: 'REFUND_DUE' } : {};
}
