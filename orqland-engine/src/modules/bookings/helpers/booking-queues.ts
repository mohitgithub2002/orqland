import { and, inArray, or, sql, type SQL } from 'drizzle-orm';
import { serviceBookings } from '@/infrastructure/database/schema';
import { bookingsConfig } from '@/config/bookings.config';

/** Tabs on the workspace Bookings page. */
export const BOOKING_QUEUES = ['ALL', 'REQUESTS', 'UPCOMING', 'TODAY', 'ONGOING', 'COMPLETED', 'CANCELLED'] as const;
export type BookingQueue = (typeof BOOKING_QUEUES)[number];

const startCol = () => sql`coalesce(${serviceBookings.scheduledStart}, ${serviceBookings.requestedStart})`;
const withinLead = () => sql`${startCol()} <= now() + make_interval(mins => ${bookingsConfig.leadMinutes})`;

/** Waiting for an answer: a new booking / request, or a time proposal waiting for either side. */
const AWAITING_REPLY = ['PENDING', 'TIME_PROPOSED'] as const;

/**
 * Same rule as orders: every booking (any service type, slot / request / session) stays in UPCOMING until
 * BOOKING_LEAD_MINUTES (60) before its time, then moves to New (REQUESTS) or Processing (TODAY).
 *
 * REQUESTS  "New": not answered yet (booking received / requested, or a time proposal) and due within the hour
 * UPCOMING  received or confirmed, more than an hour away (answer requests from here too)
 * TODAY     "Processing": confirmed and due within the hour (start preparation / travel / wait for the customer)
 * ONGOING   getting ready, waiting, travelling, arrived or in progress
 */
export function bookingQueueCondition(queue: BookingQueue): SQL | undefined {
  switch (queue) {
    case 'ALL':
      return undefined;
    case 'REQUESTS':
      return and(inArray(serviceBookings.status, [...AWAITING_REPLY]), withinLead());
    case 'UPCOMING':
      return and(inArray(serviceBookings.status, [...AWAITING_REPLY, 'CONFIRMED']), sql`not (${withinLead()})`);
    case 'TODAY':
      return and(inArray(serviceBookings.status, ['CONFIRMED']), withinLead());
    case 'ONGOING':
      return inArray(serviceBookings.status, ['PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS']);
    case 'COMPLETED':
      return inArray(serviceBookings.status, ['COMPLETED']);
    case 'CANCELLED':
      return or(inArray(serviceBookings.status, ['REJECTED', 'CANCELLED', 'NO_SHOW', 'EXPIRED']));
  }
}
