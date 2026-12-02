import { registerAs } from '@nestjs/config';

const num = (name: string, fallback: number) => {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
};

/** Configuration for the Orders module. */
export const ordersConfig = {
  /**
   * ONLINE orders still unpaid and not yet accepted this many minutes after placement are cancelled by the system and
   * their reserved stock is released ("failed or expired payments"). 0 disables the rule.
   */
  paymentHoldMinutes: num('ORDER_PAYMENT_HOLD_MINUTES', 60),
  /** SLA target for a workspace to accept a new order, used by the operations overview. */
  slaAcceptMinutes: num('ORDER_SLA_ACCEPT_MINUTES', 15),
  /** Default preparation time offered when the workspace accepts / starts preparing an order. */
  defaultPreparationMinutes: num('ORDER_DEFAULT_PREPARATION_MINUTES', 15),
  /** Each "+N min" press extends the preparation timer by this much. */
  preparationExtensionMinutes: num('ORDER_PREPARATION_EXTENSION_MINUTES', 2),
  /** Customers can request a return for this many hours after delivery / pickup (0 = no limit). */
  returnWindowHours: num('ORDER_RETURN_WINDOW_HOURS', 48),
  /** A scheduled delivery or pickup must be at least this many minutes from now. */
  minScheduleLeadMinutes: num('ORDER_MIN_SCHEDULE_LEAD_MINUTES', 60),
  /** How far ahead a customer can schedule a delivery or pickup. */
  maxScheduleDays: num('ORDER_MAX_SCHEDULE_DAYS', 14),
  /** Scheduled orders stay in Upcoming until this many minutes before the scheduled time, then move to New / Processing. */
  scheduleLeadMinutes: num('ORDER_SCHEDULE_LEAD_MINUTES', 60),
  /** Defaults for the total fulfilment time when the workspace has not set its own buffers (minutes). */
  assignmentBufferMinutes: num('ORDER_ASSIGNMENT_BUFFER_MINUTES', 5),
  handoverBufferMinutes: num('ORDER_HANDOVER_BUFFER_MINUTES', 5),
  /** Travel time assumed when the pickup point or the customer's address has no coordinates. */
  defaultTravelMinutes: num('ORDER_DEFAULT_TRAVEL_MINUTES', 20),
  /** Timezone used when the workspace has no delivery settings yet (scheduling, delay and month boundaries). */
  defaultTimezone: process.env.ORDER_DEFAULT_TIMEZONE || 'Asia/Kolkata',
  /** Secret for the 4-digit customer pickup code (defaults to the delivery OTP / fingerprint secret). */
  pickupCodeSecret: () => process.env.ORDER_PICKUP_CODE_SECRET || process.env.DELIVERY_OTP_SECRET || process.env.DA_FINGERPRINT_SECRET || '',
};

export type OrdersConfig = typeof ordersConfig;

export default registerAs('orders', () => ordersConfig);
