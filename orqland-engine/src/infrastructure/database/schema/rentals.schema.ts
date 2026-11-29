import { sql } from 'drizzle-orm';
import { boolean, char, check, index, integer, jsonb, numeric, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
// Existing ORQLAND tables (read-only references — never altered by this module).
import { orqListings, orqListingVariants } from './listings.schema';
import { orqspaces } from './orqspaces.schema';
import { orqUsers } from './users.schema';
import { actorRoleEnum, orderPaymentMethodEnum, type AddressSnapshot, type BuyerSnapshot } from './orders.schema';

/**
 * Rentals (Order lifecycle PDF "RENTAL — Seller workflow"): request → review → confirmed → handover (customer pickup or
 * seller delivery) → active (extend / close early) → return (customer return or seller pickup) → inspection →
 * completed with the final amount. An active rental past its return time shows OVERDUE with the delay.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });
const money = (name: string) => numeric(name, { precision: 12, scale: 2 });
const updatedAt = () =>
  ts('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** INSTANT = requested start and end; SCHEDULED = selected start and end. */
export const rentalModeEnum = pgEnum('rental_mode', ['INSTANT', 'SCHEDULED']);
export const rentalStatusEnum = pgEnum('rental_status', [
  'REQUESTED',
  'CONFIRMED',
  'REJECTED',
  /** Seller delivery started ("Start delivery"). */
  'OUT_FOR_DELIVERY',
  'ACTIVE',
  /** Seller pickup started ("Start pickup"). */
  'RETURN_PICKUP',
  /** Item back with the seller, waiting for inspection. */
  'RETURNED',
  'COMPLETED',
  'CANCELLED',
]);
export const rentalHandoverMethodEnum = pgEnum('rental_handover_method', ['CUSTOMER_PICKUP', 'SELLER_DELIVERY']);
export const rentalReturnMethodEnum = pgEnum('rental_return_method', ['CUSTOMER_RETURN', 'SELLER_PICKUP']);
export const rentalRateUnitEnum = pgEnum('rental_rate_unit', ['HOUR', 'DAY']);

export type RentalMode = (typeof rentalModeEnum.enumValues)[number];
export type RentalStatus = (typeof rentalStatusEnum.enumValues)[number];
export type RentalHandoverMethod = (typeof rentalHandoverMethodEnum.enumValues)[number];
export type RentalReturnMethod = (typeof rentalReturnMethodEnum.enumValues)[number];
export type RentalRateUnit = (typeof rentalRateUnitEnum.enumValues)[number];
export type RentalItemCondition = 'GOOD' | 'DAMAGED' | 'MISSING_ITEMS';
export type RentalPaymentStatus = 'PENDING' | 'PAID' | 'PARTIALLY_PAID' | 'REFUND_DUE' | 'REFUNDED';

/** How a RENTAL listing is rented out (rate per hour / day of its variant price, deposit, handover options). */
export const rentalOfferings = pgTable(
  'rental_offerings',
  {
    listingId: uuid('listing_id')
      .primaryKey()
      .references(() => orqListings.id, { onDelete: 'cascade' }),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'cascade' }),
    rateUnit: rentalRateUnitEnum('rate_unit').notNull().default('DAY'),
    depositAmount: money('deposit_amount').notNull().default('0'),
    minUnits: smallint('min_units').notNull().default(1),
    maxUnits: smallint('max_units').notNull().default(30),
    allowInstant: boolean('allow_instant').notNull().default(true),
    allowScheduled: boolean('allow_scheduled').notNull().default(true),
    offersDelivery: boolean('offers_delivery').notNull().default(true),
    offersPickupReturn: boolean('offers_pickup_return').notNull().default(true),
    /** Charged per started unit after the return time (OVERDUE). */
    lateFeePerUnit: money('late_fee_per_unit').notNull().default('0'),
    isActive: boolean('is_active').notNull().default(true),
    updatedByUserId: uuid('updated_by_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('rental_offerings_orqspace_idx').on(t.orqspaceId),
    check('rental_offerings_units_chk', sql`${t.minUnits} >= 1 AND ${t.maxUnits} >= ${t.minUnits}`),
    check('rental_offerings_amounts_chk', sql`${t.depositAmount} >= 0 AND ${t.lateFeePerUnit} >= 0`),
  ],
);

export const rentalBookings = pgTable(
  'rental_bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rentalNumber: varchar('rental_number', { length: 24 }).notNull().unique(),
    orqspaceId: uuid('orqspace_id')
      .notNull()
      .references(() => orqspaces.id, { onDelete: 'restrict' }),
    listingId: uuid('listing_id').references(() => orqListings.id, { onDelete: 'set null' }),
    variantId: uuid('variant_id').references(() => orqListingVariants.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => orqUsers.id, { onDelete: 'restrict' }),
    mode: rentalModeEnum('mode').notNull(),
    status: rentalStatusEnum('status').notNull().default('REQUESTED'),
    title: varchar('title', { length: 255 }).notNull(),
    variantLabel: varchar('variant_label', { length: 255 }),
    imageUrl: text('image_url'),
    quantity: smallint('quantity').notNull().default(1),
    rateUnit: rentalRateUnitEnum('rate_unit').notNull(),
    /** Price per item per unit (hour / day), snapshotted from the variant. */
    rateAmount: money('rate_amount').notNull(),
    depositAmount: money('deposit_amount').notNull().default('0'),
    startAt: ts('start_at').notNull(),
    /** Return due. Moves when an extension is approved. */
    endAt: ts('end_at').notNull(),
    originalEndAt: ts('original_end_at').notNull(),
    handoverMethod: rentalHandoverMethodEnum('handover_method').notNull(),
    returnMethod: rentalReturnMethodEnum('return_method').notNull(),
    customerSnapshot: jsonb('customer_snapshot').$type<BuyerSnapshot>().notNull(),
    /** Delivery / pickup address for seller delivery or seller pickup. */
    addressSnapshot: jsonb('address_snapshot').$type<AddressSnapshot>(),
    customerNote: text('customer_note'),
    // Amounts
    baseAmount: money('base_amount').notNull(),
    extensionAmount: money('extension_amount').notNull().default('0'),
    lateFeeAmount: money('late_fee_amount').notNull().default('0'),
    damageAmount: money('damage_amount').notNull().default('0'),
    /** Early closure refund (negative) or other adjustment. */
    adjustmentAmount: money('adjustment_amount').notNull().default('0'),
    /** Set when the rental is closed: base + extensions + late fee + damage + adjustment. */
    finalAmount: money('final_amount'),
    paymentMethod: orderPaymentMethodEnum('payment_method').notNull(),
    paymentStatus: varchar('payment_status', { length: 16 }).$type<RentalPaymentStatus>().notNull().default('PENDING'),
    // Stage timestamps
    acceptedAt: ts('accepted_at'),
    rejectedAt: ts('rejected_at'),
    rejectionReason: text('rejection_reason'),
    deliveryStartedAt: ts('delivery_started_at'),
    handedOverAt: ts('handed_over_at'),
    returnPickupStartedAt: ts('return_pickup_started_at'),
    returnedAt: ts('returned_at'),
    inspectedAt: ts('inspected_at'),
    completedAt: ts('completed_at'),
    cancelledAt: ts('cancelled_at'),
    cancellationReason: text('cancellation_reason'),
    cancelledByRole: actorRoleEnum('cancelled_by_role'),
    overdueNotifiedAt: ts('overdue_notified_at'),
    // Inspection ("Check condition and record damage or missing items")
    itemCondition: varchar('item_condition', { length: 16 }).$type<RentalItemCondition>(),
    inspectionNotes: text('inspection_notes'),
    // Early closure (seller or customer)
    earlyClosureRequestedAt: ts('early_closure_requested_at'),
    earlyClosureRequestedByRole: actorRoleEnum('early_closure_requested_by_role'),
    earlyClosureNote: text('early_closure_note'),
    idempotencyKey: varchar('idempotency_key', { length: 64 }).notNull(),
    version: integer('version').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('rental_bookings_customer_idempotency_uq').on(t.customerId, t.idempotencyKey),
    index('rental_bookings_orqspace_status_idx').on(t.orqspaceId, t.status, t.startAt),
    index('rental_bookings_customer_idx').on(t.customerId, t.createdAt.desc()),
    index('rental_bookings_variant_period_idx').on(t.variantId, t.startAt, t.endAt),
    check('rental_bookings_period_chk', sql`${t.endAt} > ${t.startAt}`),
    check('rental_bookings_quantity_chk', sql`${t.quantity} BETWEEN 1 AND 100`),
    check('rental_bookings_condition_chk', sql`${t.itemCondition} IS NULL OR ${t.itemCondition} IN ('GOOD', 'DAMAGED', 'MISSING_ITEMS')`),
    check('rental_bookings_payment_status_chk', sql`${t.paymentStatus} IN ('PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUND_DUE', 'REFUNDED')`),
    check('rental_bookings_amounts_chk', sql`${t.baseAmount} >= 0 AND ${t.extensionAmount} >= 0 AND ${t.lateFeeAmount} >= 0 AND ${t.damageAmount} >= 0`),
  ],
);

/** "Extension request": the customer asks for a new return time; the seller approves (with the extra cost) or rejects. */
export const rentalExtensionRequests = pgTable(
  'rental_extension_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rentalId: uuid('rental_id')
      .notNull()
      .references(() => rentalBookings.id, { onDelete: 'cascade' }),
    currentEndAt: ts('current_end_at').notNull(),
    requestedEndAt: ts('requested_end_at').notNull(),
    additionalAmount: money('additional_amount').notNull(),
    /** PENDING | APPROVED | REJECTED | WITHDRAWN */
    status: varchar('status', { length: 10 }).notNull().default('PENDING'),
    note: text('note'),
    responseNote: text('response_note'),
    requestedAt: ts('requested_at').notNull().defaultNow(),
    respondedAt: ts('responded_at'),
    respondedByUserId: uuid('responded_by_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('rental_extension_requests_open_uq')
      .on(t.rentalId)
      .where(sql`${t.status} = 'PENDING'`),
    check('rental_extension_requests_status_chk', sql`${t.status} IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')`),
    check('rental_extension_requests_end_chk', sql`${t.requestedEndAt} > ${t.currentEndAt}`),
  ],
);

export const rentalEvents = pgTable(
  'rental_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rentalId: uuid('rental_id')
      .notNull()
      .references(() => rentalBookings.id, { onDelete: 'cascade' }),
    fromStatus: rentalStatusEnum('from_status'),
    toStatus: rentalStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => orqUsers.id, { onDelete: 'set null' }),
    actorRole: actorRoleEnum('actor_role').notNull(),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: ts('created_at')
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [index('rental_events_rental_idx').on(t.rentalId, t.createdAt)],
);
