import type { ServiceBookingStatus, ServiceType } from '@/infrastructure/database/schema';

/**
 * Service types that serve one customer at a time (one chair, one provider). For these, a time that is already
 * booked is unavailable to everyone else (product feedback, Dec 2026). Dine-in is seat-based instead: its capacity is
 * the number of seats in the slot.
 */
export const ONE_AT_A_TIME_TYPES: ServiceType[] = ['AT_PROVIDER_LOCATION', 'AT_CUSTOMER_LOCATION', 'CONSULTING'];

/** Bookings that occupy their time: confirmed and anything after it until the service ends. */
export const TIME_HOLDING_STATUSES: ServiceBookingStatus[] = ['CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS'];

export interface TimeRange {
  start: Date;
  end: Date;
}

/** Half-open ranges [start, end): back-to-back bookings do not conflict. */
export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

export function firstConflict<T extends TimeRange>(wanted: TimeRange, taken: T[]): T | null {
  return taken.find((t) => rangesOverlap(wanted, t)) ?? null;
}

/** Start preparation opens this many minutes before the booking (the booking moves from Upcoming to Today then). */
export function preparationOpensAt(start: Date, leadMinutes: number): Date {
  return new Date(start.getTime() - leadMinutes * 60_000);
}
