import { createHmac, timingSafeEqual } from 'crypto';
import { ordersConfig } from '@/config/orders.config';

/**
 * 4-digit code the customer shows when collecting a pickup order ("Pickup verification" — OTP or order reference).
 * Derived from the order id with a server secret, so nothing reversible is stored and the customer's order view can
 * recompute it.
 */
export function pickupCodeFor(orderId: string): string {
  const secret = ordersConfig.pickupCodeSecret();
  if (secret.length < 32) throw new Error('ORDER_PICKUP_CODE_SECRET (or DELIVERY_OTP_SECRET / DA_FINGERPRINT_SECRET) must be at least 32 characters');
  const digest = createHmac('sha256', secret).update(`pickup|${orderId}`).digest();
  return String(digest.readUInt32BE(0) % 10_000).padStart(4, '0');
}

export function verifyPickupCode(orderId: string, code: string): boolean {
  const expected = Buffer.from(pickupCodeFor(orderId));
  const given = Buffer.from(code.trim());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The order number the customer reads out, compared case- and space-insensitively. */
export function matchesOrderReference(orderNumber: string, reference: string): boolean {
  const norm = (v: string) => v.replace(/[\s-]/g, '').toUpperCase();
  return norm(orderNumber) === norm(reference);
}
