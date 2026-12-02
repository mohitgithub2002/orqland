import type { OrderStatus } from '@/infrastructure/database/schema';
import { isPickupFulfilment, type TimingInput } from './order-timing';

export const ORDER_DELIVERY_TYPES = ['STANDARD_DELIVERY', 'SCHEDULED_DELIVERY', 'PICKUP', 'SCHEDULED_PICKUP'] as const;
export type OrderDeliveryType = (typeof ORDER_DELIVERY_TYPES)[number];

/**
 * The four product delivery types (product feedback, Nov 2026):
 * standard delivery (agent delivers now), scheduled delivery (at a set time), pickup (customer collects, OTP),
 * scheduled pickup (customer collects at a set time).
 */
export function deliveryTypeOf(o: Pick<TimingInput, 'requestedFulfilment' | 'fulfilmentMethod' | 'deliveryAddressSnapshot' | 'scheduledFor'>): OrderDeliveryType {
  const pickup = isPickupFulfilment(o);
  if (o.scheduledFor) return pickup ? 'SCHEDULED_PICKUP' : 'SCHEDULED_DELIVERY';
  return pickup ? 'PICKUP' : 'STANDARD_DELIVERY';
}

export type StageState = 'DONE' | 'CURRENT' | 'PENDING';

export interface OrderStage {
  key: string;
  label: string;
  description: string | null;
  at: Date | null;
  state: StageState;
}

export interface StagesInput extends TimingInput {
  createdAt: Date;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  dispatchedAt: Date | null;
  cancelledAt: Date | null;
  scheduleConfirmedAt: Date | null;
  scheduleWindowOpenedAt: Date | null;
  agentAssignedAt: Date | null;
  customerArrivedAt: Date | null;
  pickupVerifiedAt: Date | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
}

type Def = [key: string, label: string, description: string | null, at: Date | null];

/** First time the order entered `status`, from order_status_history. */
export type HistoryLookup = (status: OrderStatus) => Date | null;

/** Lifecycle stages from the Order lifecycle PDF (A–D), each with the timestamp it was reached. */
export function orderStages(o: StagesInput, firstAt: HistoryLookup): OrderStage[] {
  const type = deliveryTypeOf(o);
  const scheduled = type === 'SCHEDULED_DELIVERY' || type === 'SCHEDULED_PICKUP';
  const pickup = type === 'PICKUP' || type === 'SCHEDULED_PICKUP';
  const awaitingPrepAt = scheduled ? (o.scheduleWindowOpenedAt ?? (o.preparingAt && o.scheduleConfirmedAt ? o.scheduleConfirmedAt : null)) : null;

  const defs: Def[] = [
    [scheduled ? 'SCHEDULED_ORDER_RECEIVED' : 'ORDER_RECEIVED', scheduled ? 'Scheduled order received' : 'Order received', 'New order notification received by the seller', o.createdAt],
    ['ORDER_ACCEPTED', 'Order acceptance', 'Seller reviews and accepts the order', o.acceptedAt],
  ];
  if (scheduled) {
    defs.push([pickup ? 'PICKUP_SCHEDULE_CONFIRMED' : 'SCHEDULE_CONFIRMED', pickup ? 'Pickup schedule confirmation' : 'Schedule confirmation', 'Requested date and time confirmed', o.scheduleConfirmedAt]);
    defs.push(['AWAITING_PREPARATION', 'Scheduled / awaiting preparation', 'Stays scheduled until its preparation window', awaitingPrepAt]);
  }
  defs.push(['PREPARATION_STARTED', 'Preparation initiated', 'Seller begins preparing the order', o.preparingAt]);
  defs.push(['PREPARATION_COMPLETED', 'Preparation completed', 'Ready for dispatch', o.readyAt]);
  if (pickup) {
    const readyForCollection = firstAt('AWAITING_CUSTOMER_PICKUP');
    defs.push(['READY_FOR_COLLECTION', 'Waiting for customer', 'Customer is notified that the order is ready to collect', readyForCollection]);
    defs.push(['CUSTOMER_ARRIVED', 'Customer arrival / pickup initiated', null, o.customerArrivedAt ?? (o.pickupVerifiedAt ? o.pickupVerifiedAt : null)]);
    defs.push(['PICKUP_VERIFIED', 'Pickup verification', 'Verified with the pickup code or order reference', o.pickupVerifiedAt ?? (o.orderStatus === 'PICKED_UP' ? o.completedAt : null)]);
    defs.push(['PICKUP_CONFIRMED', 'Pickup confirmed', null, o.orderStatus === 'PICKED_UP' || o.completedAt ? o.completedAt : null]);
  } else {
    defs.push(['AGENT_ASSIGNED', 'Delivery agent assignment', 'An available delivery agent (or own staff) is assigned', o.agentAssignedAt]);
    defs.push(['DISPATCH_CONFIRMED', 'Dispatch confirmed', 'The agent collected the order', o.dispatchedAt]);
    defs.push(['OUT_FOR_DELIVERY', 'Out for delivery', 'In transit to the customer', o.dispatchedAt]);
    defs.push(['DELIVERY_TRACKING', 'Delivery tracking', 'Customer and seller follow the delivery live', o.dispatchedAt]);
    defs.push(['DELIVERY_CONFIRMED', 'Delivery confirmed', 'Recorded with the delivery code / proof photo', o.deliveredAt]);
  }
  defs.push(['ORDER_COMPLETED', 'Order completed', 'Fulfilment successfully closed', o.completedAt]);

  const ended = ['CANCELLED', 'REJECTED'].includes(o.orderStatus);
  let currentAssigned = ended;
  const stages: OrderStage[] = defs.map(([key, label, description, at]) => {
    if (at) return { key, label, description, at, state: 'DONE' };
    if (!currentAssigned) {
      currentAssigned = true;
      return { key, label, description, at: null, state: 'CURRENT' };
    }
    return { key, label, description, at: null, state: 'PENDING' };
  });
  if (o.orderStatus === 'DELIVERY_RECALLED') {
    const idx = stages.findIndex((s) => s.key === 'DELIVERY_CONFIRMED');
    stages.splice(idx, 0, { key: 'DELIVERY_RECALLED', label: 'Delivery recalled', description: 'The agent is bringing the order back', at: firstAt('DELIVERY_RECALLED'), state: 'DONE' });
  }
  if (ended) {
    const rejected = o.orderStatus === 'REJECTED';
    stages.push({
      key: rejected ? 'ORDER_REJECTED' : 'ORDER_CANCELLED',
      label: rejected ? 'Order declined' : 'Order cancelled',
      description: (rejected ? o.rejectionReason : o.cancellationReason) ?? null,
      at: o.cancelledAt ?? firstAt(o.orderStatus),
      state: 'DONE',
    });
  }
  return stages;
}
