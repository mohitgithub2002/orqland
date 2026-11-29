import { and, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { ordersConfig } from '@/config/orders.config';
import { orders, type OrderStatus } from '@/infrastructure/database/schema';
import { ACTIVE_ORDER_STATUSES } from './order-state-machine';

/** Tabs on the Orders / Bookings page. Each order appears where it needs attention next. */
export const ORDER_QUEUES = ['ALL', 'NEW', 'UPCOMING', 'PROCESSING', 'ONGOING', 'DELAYED', 'COMPLETED', 'CANCELLED', 'CANCEL_REQUESTS', 'SUPPORT'] as const;
export type OrderQueue = (typeof ORDER_QUEUES)[number];

export const CANCEL_REQUESTABLE_STATUSES: OrderStatus[] = ['ACCEPTED', 'PREPARING', 'READY_FOR_FULFILMENT', 'AWAITING_CUSTOMER_PICKUP'];

const cancelPending = () => and(sql`${orders.cancelRequestStatus} = 'REQUESTED'`, inArray(orders.orderStatus, CANCEL_REQUESTABLE_STATUSES))!;
const noCancelPending = () => sql`${orders.cancelRequestStatus} IS DISTINCT FROM 'REQUESTED'`;

/** Scheduled orders stay in Upcoming until `ORDER_SCHEDULE_LEAD_MINUTES` (default 60) before the scheduled time. */
export const inScheduleWindow = () =>
  or(isNull(orders.scheduledFor), sql`${orders.scheduledFor} <= now() + make_interval(mins => ${ordersConfig.scheduleLeadMinutes})`)!;
const beforeScheduleWindow = () =>
  and(isNotNull(orders.scheduledFor), sql`${orders.scheduledFor} > now() + make_interval(mins => ${ordersConfig.scheduleLeadMinutes})`)!;

/** Still being fulfilled and past its promised completion time (expected_completion_at, else the scheduled time). */
export const delayedCondition = () =>
  and(inArray(orders.orderStatus, ACTIVE_ORDER_STATUSES), sql`coalesce(${orders.expectedCompletionAt}, ${orders.scheduledFor}) < now()`)!;

/**
 * NEW        placed and due now: ASAP orders, and scheduled orders within an hour of their time ("New entries")
 * UPCOMING   scheduled orders more than an hour away, placed or accepted ("Delivery / Pickup scheduled")
 * PROCESSING accepted and due (waiting for Start Preparation — the time is set there) or in preparation
 * ONGOING    prepared, out for delivery, recalled, or waiting for customer pickup
 * DELAYED    still being fulfilled but past the promised time (shown in red with "Delayed by X minutes")
 * COMPLETED  delivered / collected
 * CANCELLED  cancelled, rejected, or the customer asked to cancel
 * CANCEL_REQUESTS  only the open customer cancel requests (subset of CANCELLED)
 * SUPPORT    returns, failed deliveries and refunds due
 */
export function queueCondition(queue: OrderQueue): SQL | undefined {
  switch (queue) {
    case 'ALL':
      return undefined;
    case 'NEW':
      return and(inArray(orders.orderStatus, ['PLACED']), inScheduleWindow());
    case 'UPCOMING':
      return and(inArray(orders.orderStatus, ['PLACED', 'ACCEPTED']), beforeScheduleWindow(), noCancelPending());
    case 'PROCESSING':
      return and(
        or(inArray(orders.orderStatus, ['PREPARING']), and(inArray(orders.orderStatus, ['ACCEPTED']), inScheduleWindow()))!,
        noCancelPending(),
      );
    case 'ONGOING':
      return and(inArray(orders.orderStatus, ['READY_FOR_FULFILMENT', 'AWAITING_CUSTOMER_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERY_RECALLED']), noCancelPending());
    case 'DELAYED':
      return delayedCondition();
    case 'COMPLETED':
      return inArray(orders.orderStatus, ['DELIVERED', 'PICKED_UP']);
    case 'CANCELLED':
      return or(inArray(orders.orderStatus, ['CANCELLED', 'REJECTED']), cancelPending());
    case 'CANCEL_REQUESTS':
      return cancelPending();
    case 'SUPPORT':
      return or(
        inArray(orders.orderStatus, ['RETURN_REQUESTED', 'DELIVERY_FAILED']),
        and(inArray(orders.orderStatus, ['RETURNED', 'CANCELLED', 'REJECTED']), inArray(orders.paymentStatus, ['REFUND_PENDING', 'PARTIALLY_REFUNDED'])),
      );
  }
}
