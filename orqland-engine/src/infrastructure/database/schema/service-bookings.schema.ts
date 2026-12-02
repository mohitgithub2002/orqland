import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
// Existing ORQLAND tables (read-only references — never altered by this module).
import { orqListings } from './listings.schema';
import { orqspaces } from './orqspaces.schema';
import { orqUsers } from './users.schema';
import { actorRoleEnum, orderPaymentMethodEnum, type AddressSnapshot, type BuyerSnapshot } from './orders.schema';

/**
 * Service bookings (Order lifecycle PDF "SERVICE" §1–7): appointments at the provider's location, at the customer's
 * location, dine-in and consulting — each by predefined slot or by customer request with date/time proposals — and
 * slot-based sessions (events, workshops, online).
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });
const money = (name: string) => numeric(name, { precision: 12, scale: 2 });
const updatedAt = () =>
  ts('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const serviceTypeEnum = pgEnum('service_type', [
  /** "At your location" — the customer comes to the provider (Figma: "At provider's location"). */
  'AT_PROVIDER_LOCATION',
  'AT_CUSTOMER_LOCATION',
  'DINE_IN',
  /** Customer visit / consulting. */
  'CONSULTING',
  'EVENT',
  'WORKSHOP',
  'ONLINE',
]);

/** SLOT = predefined slot booking; REQUEST = instant / customer-requested booking. */
export const bookingModeEnum = pgEnum('service_booking_mode', ['SLOT', 'REQUEST', 'SESSION']);

export const serviceBookingStatusEnum = pgEnum('service_booking_status', [
  /** Booking received / booking request received — waiting for the workspace. */
  'PENDING',
  /** A new date & time was proposed; waiting for the other side ("Req time change"). */
  'TIME_PROPOSED',
  /** Accepted / booking confirmed ("Upcoming booking"). */
  'CONFIRMED',
  /** "Start preparation" (Figma: GETTING READY). */
  'PREPARING',
  /** "Mark ready for customer" → waiting for the customer (at the provider's location). */
  'READY',
  /** "Start travel" (at the customer's location). */
  'TRAVELLING',
  /** "Arrived at customer location". */
  'ARRIVED',
  /** "Start service / consultation" (Figma: SERVICE IN-PROGRESS). */
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'NO_SHOW',
  /** Not answered before its time. */
  'EXPIRED',
]);

export const serviceSessionStatusEnum = pgEnum('service_session_status', ['DRAFT', 'PUBLISHED', 'PREPARING', 'LIVE', 'COMPLETED', 'CANCELLED']);

export type ServiceType = (typeof serviceTypeEnum.enumValues)[number];
export type BookingMode = (typeof bookingModeEnum.enumValues)[number];
export type ServiceBookingStatus = (typeof serviceBookingStatusEnum.enumValues)[number];
export type ServiceSessionStatus = (typeof serviceSessionStatusEnum.enumValues)[number];
export type BookingPaymentStatus = 'PENDING' | 'PAID' | 'REFUND_DUE' | 'REFUNDED';
export type ProposalStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
export type PriceUnit = 'PER_PERSON' | 'PER_BOOKING';

/** How a SERVICE listing is booked. One row per listing; configured by the workspace. */
export const serviceOfferings = pgTable(
  'service_offerings',
  {
    listingId: uuid('listing_id')
      .primaryKey()
      .references(() => orqListings.id, { onDelete: 'cascade' }),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'cascade' }),
    serviceType: serviceTypeEnum('service_type').notNull(),
    durationMinutes: smallint('duration_minutes').notNull().default(60),
    allowSlotBooking: boolean('allow_slot_booking').notNull().default(true),
    allowRequests: boolean('allow_requests').notNull().default(true),
    /** Suggested time for "Start preparation" (at the provider's / customer's location). */
    preparationMinutes: smallint('preparation_minutes').notNull().default(15),
    maxGuests: smallint('max_guests').notNull().default(1),
    priceUnit: varchar('price_unit', { length: 12 }).$type<PriceUnit>().notNull().default('PER_PERSON'),
    /** At the customer's location: how far the provider travels. */
    serviceRadiusKm: numeric('service_radius_km', { precision: 6, scale: 2 }),
    /** Completed card ring: how long the customer can raise an issue after the service. */
    supportWindowHours: smallint('support_window_hours').notNull().default(24),
    isActive: boolean('is_active').notNull().default(true),
    updatedByUserId: uuid('updated_by_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('service_offerings_orqspace_idx').on(t.orqspaceId),
    check('service_offerings_duration_chk', sql`${t.durationMinutes} BETWEEN 5 AND 1440`),
    check('service_offerings_guests_chk', sql`${t.maxGuests} BETWEEN 1 AND 500`),
    check('service_offerings_prep_chk', sql`${t.preparationMinutes} BETWEEN 0 AND 480`),
    check('service_offerings_price_unit_chk', sql`${t.priceUnit} IN ('PER_PERSON', 'PER_BOOKING')`),
  ],
);

/** Predefined appointment slots published by the workspace ("Predefined slot booking"). Capacity counts guests. */
export const serviceSlots = pgTable(
  'service_slots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'cascade' }),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => orqListings.id, { onDelete: 'cascade' }),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    capacity: smallint('capacity').notNull().default(1),
    booked: smallint('booked').notNull().default(0),
    /** OPEN | CLOSED */
    status: varchar('status', { length: 10 }).notNull().default('OPEN'),
    createdByUserId: uuid('created_by_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('service_slots_listing_start_uq').on(t.listingId, t.startsAt),
    index('service_slots_orqspace_start_idx').on(t.orqspaceId, t.startsAt),
    check('service_slots_time_chk', sql`${t.endsAt} > ${t.startsAt}`),
    check('service_slots_capacity_chk', sql`${t.capacity} BETWEEN 1 AND 500 AND ${t.booked} BETWEEN 0 AND ${t.capacity}`),
    check('service_slots_status_chk', sql`${t.status} IN ('OPEN', 'CLOSED')`),
  ],
);

/**
 * Slot-based sessions — events, workshops and online sessions ("Session created → Publish slots → Bookings received →
 * Upcoming session → Start preparation → Send participant reminders (and the meeting link, mandatory one hour before
 * an online session) → Start → Complete").
 */
export const serviceSessions = pgTable(
  'service_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionNumber: varchar('session_number', { length: 24 }).notNull().unique(),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'restrict' }),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => orqListings.id, { onDelete: 'restrict' }),
    serviceType: serviceTypeEnum('service_type').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    capacity: integer('capacity').notNull(),
    booked: integer('booked').notNull().default(0),
    seatPrice: money('seat_price').notNull(),
    status: serviceSessionStatusEnum('status').notNull().default('DRAFT'),
    venue: jsonb('venue').$type<AddressSnapshot>(),
    meetingLink: text('meeting_link'),
    meetingLinkAddedAt: ts('meeting_link_added_at'),
    meetingLinkSentAt: ts('meeting_link_sent_at'),
    /** The workspace was warned that the meeting link is still missing an hour before start. */
    meetingLinkAlertAt: ts('meeting_link_alert_at'),
    remindersSentAt: ts('reminders_sent_at'),
    publishedAt: ts('published_at'),
    preparationStartedAt: ts('preparation_started_at'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    cancelledAt: ts('cancelled_at'),
    cancellationReason: text('cancellation_reason'),
    createdByUserId: uuid('created_by_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    version: integer('version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('service_sessions_orqspace_start_idx').on(t.orqspaceId, t.startsAt),
    index('service_sessions_status_start_idx').on(t.status, t.startsAt),
    check('service_sessions_time_chk', sql`${t.endsAt} > ${t.startsAt}`),
    check('service_sessions_capacity_chk', sql`${t.capacity} BETWEEN 1 AND 100000 AND ${t.booked} BETWEEN 0 AND ${t.capacity}`),
    check('service_sessions_type_chk', sql`${t.serviceType} IN ('EVENT', 'WORKSHOP', 'ONLINE')`),
    check('service_sessions_price_chk', sql`${t.seatPrice} >= 0`),
  ],
);

/** One booking by one customer: an appointment (slot or request) or seats in a session. */
export const serviceBookings = pgTable(
  'service_bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingNumber: varchar('booking_number', { length: 24 }).notNull().unique(),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'restrict' }),
    listingId: uuid('listing_id').references(() => orqListings.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => orqUsers.id, { onDelete: 'restrict' }),
    slotId: uuid('slot_id').references(() => serviceSlots.id, { onDelete: 'set null' }),
    sessionId: uuid('session_id').references(() => serviceSessions.id, { onDelete: 'restrict' }),
    serviceType: serviceTypeEnum('service_type').notNull(),
    mode: bookingModeEnum('mode').notNull(),
    status: serviceBookingStatusEnum('status').notNull().default('PENDING'),
    // Snapshots
    title: varchar('title', { length: 255 }).notNull(),
    imageUrl: text('image_url'),
    durationMinutes: smallint('duration_minutes').notNull(),
    guests: smallint('guests').notNull().default(1),
    priceUnit: varchar('price_unit', { length: 12 }).$type<PriceUnit>().notNull(),
    unitPrice: money('unit_price').notNull(),
    totalAmount: money('total_amount').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('INR'),
    paymentMethod: orderPaymentMethodEnum('payment_method').notNull(),
    paymentStatus: varchar('payment_status', { length: 12 }).$type<BookingPaymentStatus>().notNull().default('PENDING'),
    customerSnapshot: jsonb('customer_snapshot').$type<BuyerSnapshot>().notNull(),
    /** Where the service happens: the customer's address (at the customer's location) or the workspace's. */
    serviceAddress: jsonb('service_address').$type<AddressSnapshot>(),
    /** Workspace → customer distance for at-customer bookings (Mapbox when configured). */
    distanceKm: numeric('distance_km', { precision: 8, scale: 2 }),
    travelMinutes: integer('travel_minutes'),
    /**
     * At the customer's location: the person the workspace sends. Name and phone only — this person is not tracked by
     * GPS; the workspace shares the customer's location with them as a navigation link.
     */
    assignedStaffName: varchar('assigned_staff_name', { length: 150 }),
    assignedStaffPhone: varchar('assigned_staff_phone', { length: 20 }),
    staffAssignedAt: ts('staff_assigned_at'),
    customerNote: text('customer_note'),
    /** Customer-requested window (instant / requested bookings), e.g. 6 AM – 11 AM. */
    requestedStart: ts('requested_start').notNull(),
    requestedEnd: ts('requested_end').notNull(),
    /** Confirmed appointment time. */
    scheduledStart: ts('scheduled_start'),
    scheduledEnd: ts('scheduled_end'),
    // Date & time proposals ("Accept / Propose new date & time / Reject", "Customer accepts / proposes another time",
    // and customer reschedule requests on confirmed bookings).
    proposedStart: ts('proposed_start'),
    proposedEnd: ts('proposed_end'),
    proposedSlotId: uuid('proposed_slot_id').references(() => serviceSlots.id, { onDelete: 'set null' }),
    proposedByRole: actorRoleEnum('proposed_by_role'),
    proposalNote: text('proposal_note'),
    proposalStatus: varchar('proposal_status', { length: 10 }).$type<ProposalStatus>(),
    proposedAt: ts('proposed_at'),
    proposalCount: smallint('proposal_count').notNull().default(0),
    /** Status to return to when a proposal is declined (PENDING or CONFIRMED). */
    statusBeforeProposal: serviceBookingStatusEnum('status_before_proposal'),
    // Stage timestamps
    acceptedAt: ts('accepted_at'),
    confirmedAt: ts('confirmed_at'),
    preparationStartedAt: ts('preparation_started_at'),
    preparationMinutes: smallint('preparation_minutes'),
    readyAt: ts('ready_at'),
    travelStartedAt: ts('travel_started_at'),
    arrivedAt: ts('arrived_at'),
    /** "Customer arrived (info)". */
    customerArrivedAt: ts('customer_arrived_at'),
    serviceStartedAt: ts('service_started_at'),
    completedAt: ts('completed_at'),
    rejectedAt: ts('rejected_at'),
    rejectionReason: text('rejection_reason'),
    cancelledAt: ts('cancelled_at'),
    cancellationReason: text('cancellation_reason'),
    cancelledByRole: actorRoleEnum('cancelled_by_role'),
    /** Online sessions: when the participant was sent the meeting link. */
    meetingLinkSentAt: ts('meeting_link_sent_at'),
    reminderSentAt: ts('reminder_sent_at'),
    idempotencyKey: varchar('idempotency_key', { length: 64 }).notNull(),
    version: integer('version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('service_bookings_customer_idempotency_uq').on(t.customerId, t.idempotencyKey),
    index('service_bookings_orqspace_status_idx').on(t.orqspaceId, t.status, t.requestedStart),
    index('service_bookings_customer_idx').on(t.customerId, t.createdAt.desc()),
    index('service_bookings_session_idx').on(t.sessionId),
    index('service_bookings_slot_idx').on(t.slotId),
    check('service_bookings_guests_chk', sql`${t.guests} BETWEEN 1 AND 500`),
    check('service_bookings_amount_chk', sql`${t.totalAmount} >= 0 AND ${t.unitPrice} >= 0`),
    check('service_bookings_window_chk', sql`${t.requestedEnd} > ${t.requestedStart}`),
    check('service_bookings_session_chk', sql`(${t.mode} = 'SESSION') = (${t.sessionId} IS NOT NULL)`),
    check('service_bookings_payment_status_chk', sql`${t.paymentStatus} IN ('PENDING', 'PAID', 'REFUND_DUE', 'REFUNDED')`),
    check('service_bookings_proposal_status_chk', sql`${t.proposalStatus} IS NULL OR ${t.proposalStatus} IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')`),
  ],
);

/** Every booking status change (timeline + audit). */
export const serviceBookingEvents = pgTable(
  'service_booking_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => serviceBookings.id, { onDelete: 'cascade' }),
    fromStatus: serviceBookingStatusEnum('from_status'),
    toStatus: serviceBookingStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    actorRole: actorRoleEnum('actor_role').notNull(),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: ts('created_at')
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [index('service_booking_events_booking_idx').on(t.bookingId, t.createdAt)],
);
