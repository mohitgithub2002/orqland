import type { OrderStatus } from '@/infrastructure/database/schema';
import { ACTIVE_ORDER_STATUSES } from './order-state-machine';

export interface TimingInput {
  orderStatus: OrderStatus;
  requestedFulfilment: string;
  fulfilmentMethod: string | null;
  deliveryAddressSnapshot: unknown;
  scheduledFor: Date | null;
  expectedCompletionAt: Date | null;
  readyAt: Date | null;
  completedAt: Date | null;
  deliveredAt: Date | null;
}

export interface OrderTiming {
  /** The promised time the order is measured against (null until preparation starts, except scheduled orders). */
  targetAt: Date | null;
  /** Minutes until the promised time while the order is on time (null when there is no target or it has passed). */
  remainingMinutes: number | null;
  /** Whole minutes past the promised time; keeps growing until completion, then frozen. 0 when on time. */
  delayMinutes: number;
  isDelayed: boolean;
}

export const isPickupFulfilment = (o: Pick<TimingInput, 'requestedFulfilment' | 'fulfilmentMethod' | 'deliveryAddressSnapshot'>) =>
  o.fulfilmentMethod === 'PICKUP' || (o.fulfilmentMethod === null && (o.requestedFulfilment === 'PICKUP' || !o.deliveryAddressSnapshot));

/**
 * Remaining time and delay for an order (Order lifecycle PDF §4 "Order delay status").
 * - Delivery orders are measured until delivery; pickup orders until they are ready for collection
 *   (a customer arriving late does not make the seller late).
 * - The target is the scheduled time for scheduled orders, otherwise the completion promised at Start Preparation.
 */
export function orderTiming(o: TimingInput, now: Date = new Date()): OrderTiming {
  const targetAt = o.scheduledFor ?? o.expectedCompletionAt;
  if (!targetAt) return { targetAt: null, remainingMinutes: null, delayMinutes: 0, isDelayed: false };

  const pickup = isPickupFulfilment(o);
  let stoppedAt: Date | null = null;
  if (pickup && (o.orderStatus === 'AWAITING_CUSTOMER_PICKUP' || o.orderStatus === 'PICKED_UP')) stoppedAt = o.readyAt ?? o.completedAt;
  else if (o.orderStatus === 'DELIVERED' || o.orderStatus === 'PICKED_UP' || o.orderStatus === 'RETURN_REQUESTED' || o.orderStatus === 'RETURNED') {
    stoppedAt = o.completedAt ?? o.deliveredAt;
  } else if (!ACTIVE_ORDER_STATUSES.includes(o.orderStatus)) {
    return { targetAt, remainingMinutes: null, delayMinutes: 0, isDelayed: false };
  }

  const end = stoppedAt ?? now;
  const overMs = end.getTime() - targetAt.getTime();
  const delayMinutes = overMs > 0 ? Math.floor(overMs / 60_000) : 0;
  const remainingMinutes = !stoppedAt && overMs < 0 ? Math.ceil(-overMs / 60_000) : null;
  return { targetAt, remainingMinutes, delayMinutes, isDelayed: delayMinutes > 0 };
}
