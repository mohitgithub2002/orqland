import type { ActorRole, ServiceBookingStatus, ServiceType } from '@/infrastructure/database/schema';

/** Appointment types (one customer per booking) vs slot-based sessions (many participants). */
export const APPOINTMENT_TYPES: ServiceType[] = ['AT_PROVIDER_LOCATION', 'AT_CUSTOMER_LOCATION', 'DINE_IN', 'CONSULTING'];
export const SESSION_TYPES: ServiceType[] = ['EVENT', 'WORKSHOP', 'ONLINE'];

export const ACTIVE_BOOKING_STATUSES: ServiceBookingStatus[] = ['PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS'];
export const TERMINAL_BOOKING_STATUSES: ServiceBookingStatus[] = ['COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'];
/** Statuses that hold capacity in a slot or session. */
export const HOLDING_STATUSES: ServiceBookingStatus[] = ['PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS'];

/**
 * The service steps after confirmation, per service type (Order lifecycle PDF "SERVICE" 1–7):
 * 1 At your location:  Accepted → Upcoming → (1 hour before) Start preparation → Waiting for customer →
 *                      (Customer arrived — a notification, not a button) → Start service → Service completed
 * 2 At customer's:     Assign a person (name + phone) → Start preparation → Start travel → Arrived at customer location
 *                      (no GPS check — the assigned person is not tracked) → Start service → Complete
 * 3 Dine-in:           seat booking per slot → (Customer arrived) → Start service → Complete
 * 4 Consulting:        (Customer arrived) → Start consultation → Complete consultation
 * 5–7 Sessions:        driven by the session (start / complete); each booking is a participant.
 */
export const SERVICE_STEPS: Record<ServiceType, ServiceBookingStatus[]> = {
  AT_PROVIDER_LOCATION: ['CONFIRMED', 'PREPARING', 'READY', 'IN_PROGRESS', 'COMPLETED'],
  AT_CUSTOMER_LOCATION: ['CONFIRMED', 'PREPARING', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'],
  DINE_IN: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'],
  CONSULTING: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'],
  EVENT: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'],
  WORKSHOP: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'],
  ONLINE: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'],
};

/** The next service step the workspace can take from `status` for this service type (null when there is none). */
export function nextServiceStep(type: ServiceType, status: ServiceBookingStatus): ServiceBookingStatus | null {
  const steps = SERVICE_STEPS[type];
  const i = steps.indexOf(status);
  return i >= 0 && i < steps.length - 1 ? steps[i + 1] : null;
}

type Actor = 'WORKSPACE' | 'CUSTOMER' | 'SYSTEM';

/** Status changes outside the service steps (acceptance, proposals, cancellation…) and who may make them. */
const OTHER_TRANSITIONS: Partial<Record<ServiceBookingStatus, Partial<Record<ServiceBookingStatus, Actor[]>>>> = {
  PENDING: { CONFIRMED: ['WORKSPACE'], REJECTED: ['WORKSPACE'], TIME_PROPOSED: ['WORKSPACE', 'CUSTOMER'], CANCELLED: ['CUSTOMER', 'WORKSPACE'], EXPIRED: ['SYSTEM'] },
  // Accepting a proposal confirms it; declining returns to the previous status (PENDING or CONFIRMED).
  TIME_PROPOSED: {
    CONFIRMED: ['WORKSPACE', 'CUSTOMER'],
    PENDING: ['WORKSPACE', 'CUSTOMER'],
    TIME_PROPOSED: ['WORKSPACE', 'CUSTOMER'],
    REJECTED: ['WORKSPACE'],
    CANCELLED: ['CUSTOMER', 'WORKSPACE'],
    EXPIRED: ['SYSTEM'],
  },
  CONFIRMED: { TIME_PROPOSED: ['WORKSPACE', 'CUSTOMER'], CANCELLED: ['CUSTOMER', 'WORKSPACE'], NO_SHOW: ['WORKSPACE'] },
  PREPARING: { CANCELLED: ['WORKSPACE'] },
  READY: { NO_SHOW: ['WORKSPACE'], CANCELLED: ['WORKSPACE'] },
  TRAVELLING: { CANCELLED: ['WORKSPACE'] },
  ARRIVED: { NO_SHOW: ['WORKSPACE'] },
};

export function canBookingTransition(type: ServiceType, from: ServiceBookingStatus, to: ServiceBookingStatus, actor: ActorRole): boolean {
  const who: Actor = actor === 'CUSTOMER' ? 'CUSTOMER' : actor === 'SYSTEM' ? 'SYSTEM' : 'WORKSPACE';
  if (nextServiceStep(type, from) === to) {
    // Session participants follow the session (SYSTEM); appointments are moved by the workspace.
    return SESSION_TYPES.includes(type) ? who === 'SYSTEM' || who === 'WORKSPACE' : who === 'WORKSPACE';
  }
  return OTHER_TRANSITIONS[from]?.[to]?.includes(who) ?? false;
}

/** Figma titles for the status block on booking cards. */
export const BOOKING_STATUS_TITLE: Record<ServiceBookingStatus, string> = {
  PENDING: 'Booking request',
  TIME_PROPOSED: 'Time change requested',
  CONFIRMED: 'Upcoming',
  PREPARING: 'Getting ready',
  READY: 'Waiting for customer',
  TRAVELLING: 'On the way',
  ARRIVED: 'Arrived',
  IN_PROGRESS: 'Service in-progress',
  COMPLETED: 'Completed',
  REJECTED: 'Declined',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-show',
  EXPIRED: 'Expired',
};

/** Label for the workspace's next step button. */
export const STEP_ACTION_LABEL: Partial<Record<ServiceBookingStatus, string>> = {
  PREPARING: 'Start preparation',
  READY: 'Ready · wait for customer',
  TRAVELLING: 'Start travel',
  ARRIVED: 'Arrived at customer location',
  IN_PROGRESS: 'Start service',
  COMPLETED: 'Service completed',
};

export const CONSULTING_LABELS: Partial<Record<ServiceBookingStatus, string>> = { IN_PROGRESS: 'Start consultation', COMPLETED: 'Complete consultation' };
