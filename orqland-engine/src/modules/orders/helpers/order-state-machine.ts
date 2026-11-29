import type { ActorRole, OrderStatus } from '@/infrastructure/database/schema';

type TransitionTable = Record<OrderStatus, Partial<Record<OrderStatus, ActorRole[]>>>;

const W: ActorRole = 'WORKSPACE';
const C: ActorRole = 'CUSTOMER';
const S: ActorRole = 'SYSTEM';

/**
 * Allowed order transitions and who may perform them.
 * OUT_FOR_DELIVERY / DELIVERED / DELIVERY_FAILED / DELIVERY_RECALLED are driven only by delivery-task events (SYSTEM).
 * PLATFORM_ADMIN may perform any listed transition (always with a reason; audited).
 *
 * Cancellation rules (product feedback, Nov 2026): the customer cancels directly only before acceptance and can only
 * *request* it afterwards; agents can decline an offer but never cancel after accepting; only the workspace cancels a
 * live order. A live (picked-up) order is first recalled — the agent brings the goods back — and only then reassigned
 * (→ READY_FOR_FULFILMENT) or cancelled fully with a free-text reason the customer sees.
 */
export const ORDER_TRANSITIONS: TransitionTable = {
  // SYSTEM: unpaid ONLINE orders are cancelled when the payment hold expires (OrderPaymentHoldJob).
  PLACED: { ACCEPTED: [W], REJECTED: [W], CANCELLED: [C, W, S] },
  ACCEPTED: { PREPARING: [W], CANCELLED: [W] },
  PREPARING: { READY_FOR_FULFILMENT: [W], CANCELLED: [W] },
  READY_FOR_FULFILMENT: {
    AWAITING_CUSTOMER_PICKUP: [W],
    OUT_FOR_DELIVERY: [S],
    DELIVERED: [S],
    CANCELLED: [W],
  },
  AWAITING_CUSTOMER_PICKUP: { PICKED_UP: [W], READY_FOR_FULFILMENT: [W], CANCELLED: [W] },
  OUT_FOR_DELIVERY: { DELIVERED: [S], DELIVERY_FAILED: [S], DELIVERY_RECALLED: [S] },
  // Reassign / cancel are only allowed once the goods are back (checked in OrderActionsService).
  DELIVERY_RECALLED: { READY_FOR_FULFILMENT: [W], CANCELLED: [W] },
  DELIVERY_FAILED: { READY_FOR_FULFILMENT: [W], RETURNED: [W], CANCELLED: [W] },
  DELIVERED: { RETURN_REQUESTED: [C, W] },
  PICKED_UP: { RETURN_REQUESTED: [C, W] },
  RETURN_REQUESTED: { RETURNED: [W], DELIVERED: [W], PICKED_UP: [W] },
  REJECTED: {},
  CANCELLED: {},
  RETURNED: {},
};

export const TERMINAL_ORDER_STATUSES: OrderStatus[] = ['REJECTED', 'CANCELLED', 'RETURNED'];

/** Statuses in which reserved stock has not left the workspace yet. */
export const STOCK_RELEASABLE_STATUSES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_FULFILMENT',
  'AWAITING_CUSTOMER_PICKUP',
  'DELIVERY_RECALLED',
];

/** The order is still being fulfilled (counts towards remaining time / delay). */
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_FULFILMENT',
  'AWAITING_CUSTOMER_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERY_RECALLED',
];

export const COMPLETED_ORDER_STATUSES: OrderStatus[] = ['DELIVERED', 'PICKED_UP'];

export function canTransition(from: OrderStatus, to: OrderStatus, actor: ActorRole): boolean {
  const allowed = ORDER_TRANSITIONS[from]?.[to];
  if (!allowed) return false;
  return actor === 'PLATFORM_ADMIN' || allowed.includes(actor);
}

export function allowedNextStatuses(from: OrderStatus, actor: ActorRole): OrderStatus[] {
  return (Object.keys(ORDER_TRANSITIONS[from] ?? {}) as OrderStatus[]).filter((to) => canTransition(from, to, actor));
}
