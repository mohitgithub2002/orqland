import { haversineKm } from '@/features/dashboard/common/utils/geo';
import type { Order } from '../types/order.types';

/** "Online · Paid", "Cash on delivery", "COD · Paid". */
export function paymentLabel(o: Pick<Order, 'paymentMethod' | 'paymentStatus'>): string {
  if (o.paymentMethod === 'COD') return o.paymentStatus === 'PAID' ? 'COD · Paid' : 'Cash on delivery';
  return { PAID: 'Online · Paid', PENDING: 'Online · Unpaid', FAILED: 'Payment failed', REFUND_PENDING: 'Refund due', PARTIALLY_REFUNDED: 'Part refunded', REFUNDED: 'Refunded' }[o.paymentStatus];
}

/** The four product delivery types: standard / scheduled delivery, pickup / scheduled pickup. */
export const DELIVERY_TYPE_LABEL: Record<Order['deliveryType'], string> = {
  STANDARD_DELIVERY: 'Standard delivery',
  SCHEDULED_DELIVERY: 'Scheduled delivery',
  PICKUP: 'Pickup',
  SCHEDULED_PICKUP: 'Scheduled pickup',
};

export function deliveryTypeLabel(o: Pick<Order, 'deliveryType' | 'fulfilmentMethod'>): string {
  const base = DELIVERY_TYPE_LABEL[o.deliveryType] ?? 'Delivery';
  return o.fulfilmentMethod === 'SELF_DELIVERY' ? `${base} · own staff` : base;
}

export const addressLine1 = (o: Order) =>
  o.deliveryAddressSnapshot ? [o.deliveryAddressSnapshot.doorNo, o.deliveryAddressSnapshot.street].filter(Boolean).join(', ') || o.deliveryAddressSnapshot.city || '—' : 'Collect from the shop';
export const addressLine2 = (o: Order) =>
  o.deliveryAddressSnapshot ? [o.deliveryAddressSnapshot.landmark, o.deliveryAddressSnapshot.city, o.deliveryAddressSnapshot.pincode].filter(Boolean).join(', ') : '';

export const totalQuantity = (o: Order) => o.items.reduce((n, i) => n + i.quantity, 0);
export const primaryItem = (o: Order) => o.items[0];

/** "Jan 15, 2026 at 3:00 pm", in the workspace's timezone when given. */
export function formatWhen(value: string | null | undefined, timeZone?: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return `${d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric', timeZone })} at ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone })}`;
}

/**
 * Remaining time / delay, recomputed every tick on the client (same rules as the engine's orderTiming):
 * measured against the scheduled time or the completion promised at Start Preparation; pickup orders stop the clock
 * when they are ready for collection, deliveries when delivered.
 */
export function orderTimingNow(o: Order, now: number): { target: number | null; remaining: number | null; delay: number; done: boolean } {
  const targetIso = o.scheduledFor ?? o.expectedCompletionAt;
  if (!targetIso) return { target: null, remaining: null, delay: 0, done: false };
  const target = new Date(targetIso).getTime();
  const pickup = isPickupOrder(o);
  const active = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY_FOR_FULFILMENT', 'AWAITING_CUSTOMER_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERY_RECALLED'].includes(o.orderStatus);
  let end: number | null = null;
  if (pickup && (o.orderStatus === 'AWAITING_CUSTOMER_PICKUP' || o.orderStatus === 'PICKED_UP')) end = new Date(o.readyAt ?? o.completedAt ?? now).getTime();
  else if (['DELIVERED', 'PICKED_UP', 'RETURN_REQUESTED', 'RETURNED'].includes(o.orderStatus)) end = new Date(o.completedAt ?? o.deliveredAt ?? now).getTime();
  else if (!active) return { target, remaining: null, delay: 0, done: true };
  const over = (end ?? now) - target;
  return { target, remaining: end === null && over < 0 ? Math.ceil(-over / 60_000) : null, delay: over > 0 ? Math.floor(over / 60_000) : 0, done: end !== null };
}

/** "1h 05m" / "12 min" */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** Minutes left (negative when overdue). */
export const minutesLeft = (due: string | null | undefined, now: number) => (due ? (new Date(due).getTime() - now) / 60_000 : null);

/** City travel time for display only (~20 km/h + 5 min handover). */
export const travelMinutes = (km: number | null | undefined) => (km === null || km === undefined ? null : Math.round((km / 20) * 60 + 5));

/** Agent progress towards a point, 0–1, from where the agent was when they accepted (straight line). */
export function agentDistanceKm(o: Order, target: 'pickup' | 'dropoff'): number | null {
  const a = o.delivery?.agent;
  const d = o.delivery;
  if (!a || !d || a.lastLat === null || a.lastLng === null) return null;
  const lat = target === 'pickup' ? d.pickupLat : d.dropoffLat;
  const lng = target === 'pickup' ? d.pickupLng : d.dropoffLng;
  if (lat === null || lng === null) return null;
  return haversineKm({ lat: a.lastLat, lng: a.lastLng }, { lat, lng });
}

export const reasonFor = (o: Order, status: string) => [...o.history].reverse().find((h) => h.toStatus === status)?.reason ?? null;

export const refundDue = (o: Order) => o.paymentStatus === 'REFUND_PENDING' || o.paymentStatus === 'PARTIALLY_REFUNDED';
export const recalled = (o: Order) => o.orderStatus === 'DELIVERY_RECALLED';
export const cancelPending = (o: Order) => o.cancelRequestStatus === 'REQUESTED' && ['ACCEPTED', 'PREPARING', 'READY_FOR_FULFILMENT', 'AWAITING_CUSTOMER_PICKUP'].includes(o.orderStatus);

/** Delivery statuses that mean a partner is (or is being) assigned and the trip is not over. */
export const ACTIVE_DELIVERY_STATUSES = ['PENDING_ASSIGNMENT', 'OFFERED', 'ACCEPTED', 'ARRIVING_AT_PICKUP', 'PICKED_UP', 'IN_TRANSIT'];
export const hasActiveDelivery = (o: Order) => !!o.delivery && ACTIVE_DELIVERY_STATUSES.includes(o.delivery.status);
export const isPickupOrder = (o: Order) => o.requestedFulfilment === 'PICKUP' || !o.deliveryAddressSnapshot;

/** Mirrors ORDER_DEFAULT_PREPARATION_MINUTES / ORDER_PREPARATION_EXTENSION_MINUTES on the engine. */
export const DEFAULT_PREP_MINUTES = 15;
/** Mirrors ORDER_SCHEDULE_LEAD_MINUTES: scheduled orders leave Upcoming an hour before their time. */
export const SCHEDULE_LEAD_MINUTES = 60;
export const PREP_EXTENSION_MINUTES = 2;
export const PREP_OPTIONS = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120];

/** 'low' blinks the card border; 'overdue' keeps it solid red. */
export function prepUrgency(o: Order, now: number): 'low' | 'overdue' | null {
  if (o.orderStatus !== 'PREPARING' || !o.preparationDueAt) return null;
  const left = (new Date(o.preparationDueAt).getTime() - now) / 60_000;
  if (left < 0) return 'overdue';
  const total = o.preparationMinutes ?? DEFAULT_PREP_MINUTES;
  return left <= Math.min(5, Math.max(2, total * 0.25)) ? 'low' : null;
}

export const formatClock = (value: string | number | Date | null | undefined) =>
  value === null || value === undefined ? '—' : new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export function navigateUrl(o: Order): string | null {
  const lat = o.delivery?.dropoffLat ?? o.deliveryAddressSnapshot?.latitude;
  const lng = o.delivery?.dropoffLng ?? o.deliveryAddressSnapshot?.longitude;
  if (lat !== null && lat !== undefined && lng !== null && lng !== undefined) return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const a = o.deliveryAddressSnapshot;
  if (!a) return null;
  const q = [a.doorNo, a.street, a.landmark, a.city, a.pincode].filter(Boolean).join(', ');
  return q ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}` : null;
}
