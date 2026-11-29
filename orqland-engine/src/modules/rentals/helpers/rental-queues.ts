import { and, inArray, sql, type SQL } from 'drizzle-orm';
import { rentalBookings } from '@/infrastructure/database/schema';

export const RENTAL_QUEUES = ['ALL', 'REQUESTS', 'UPCOMING', 'ACTIVE', 'OVERDUE', 'RETURNS', 'COMPLETED', 'CANCELLED'] as const;
export type RentalQueue = (typeof RENTAL_QUEUES)[number];

export const overdueCondition = () => and(inArray(rentalBookings.status, ['ACTIVE', 'RETURN_PICKUP']), sql`${rentalBookings.endAt} < now()`)!;

export function rentalQueueCondition(queue: RentalQueue): SQL | undefined {
  switch (queue) {
    case 'ALL':
      return undefined;
    case 'REQUESTS':
      return inArray(rentalBookings.status, ['REQUESTED']);
    case 'UPCOMING':
      return inArray(rentalBookings.status, ['CONFIRMED']);
    case 'ACTIVE':
      return inArray(rentalBookings.status, ['OUT_FOR_DELIVERY', 'ACTIVE', 'RETURN_PICKUP']);
    case 'OVERDUE':
      return overdueCondition();
    case 'RETURNS':
      return inArray(rentalBookings.status, ['RETURNED']);
    case 'COMPLETED':
      return inArray(rentalBookings.status, ['COMPLETED']);
    case 'CANCELLED':
      return inArray(rentalBookings.status, ['REJECTED', 'CANCELLED']);
  }
}
