import type { RentalRateUnit, RentalStatus } from '@/infrastructure/database/schema';

export const UNIT_MS: Record<RentalRateUnit, number> = { HOUR: 3_600_000, DAY: 86_400_000 };

/** Started units between two times (a 25-hour rental is 2 days), never below `minUnits`. */
export function billableUnits(start: Date, end: Date, unit: RentalRateUnit, minUnits = 1): number {
  const ms = Math.max(0, end.getTime() - start.getTime());
  return Math.max(minUnits, Math.ceil(ms / UNIT_MS[unit]));
}

/** Amounts in paise. */
export interface RentalPricing {
  rentalPaise: number;
  lateFeePaise: number;
  /** Negative: refund for closing early. */
  earlyClosurePaise: number;
}

/**
 * Charges when the item comes back at `returnedAt`:
 * - returned early (early closure) → refund the unused started units;
 * - returned late → late fee per started unit past the due time.
 */
export function chargesOnReturn(p: {
  startAt: Date;
  endAt: Date;
  returnedAt: Date;
  unit: RentalRateUnit;
  minUnits: number;
  ratePaise: number;
  lateFeePerUnitPaise: number;
  quantity: number;
  earlyClosure: boolean;
}): Pick<RentalPricing, 'lateFeePaise' | 'earlyClosurePaise'> {
  const billed = billableUnits(p.startAt, p.endAt, p.unit, p.minUnits);
  if (p.returnedAt < p.endAt) {
    if (!p.earlyClosure) return { lateFeePaise: 0, earlyClosurePaise: 0 };
    const used = billableUnits(p.startAt, p.returnedAt, p.unit, p.minUnits);
    return { lateFeePaise: 0, earlyClosurePaise: -Math.max(0, billed - used) * p.ratePaise * p.quantity };
  }
  const lateUnits = Math.ceil((p.returnedAt.getTime() - p.endAt.getTime() - 60_000) / UNIT_MS[p.unit]); // 1 minute grace
  return { lateFeePaise: Math.max(0, lateUnits) * p.lateFeePerUnitPaise * p.quantity, earlyClosurePaise: 0 };
}

export const LIVE_RENTAL_STATUSES: RentalStatus[] = ['OUT_FOR_DELIVERY', 'ACTIVE', 'RETURN_PICKUP'];
/** Statuses that hold the item for the rental period (availability checks). */
export const HOLDING_RENTAL_STATUSES: RentalStatus[] = ['CONFIRMED', 'OUT_FOR_DELIVERY', 'ACTIVE', 'RETURN_PICKUP', 'RETURNED'];

type Actor = 'WORKSPACE' | 'CUSTOMER' | 'SYSTEM';
export const RENTAL_TRANSITIONS: Partial<Record<RentalStatus, Partial<Record<RentalStatus, Actor[]>>>> = {
  REQUESTED: { CONFIRMED: ['WORKSPACE'], REJECTED: ['WORKSPACE'], CANCELLED: ['CUSTOMER', 'WORKSPACE'] },
  CONFIRMED: { ACTIVE: ['WORKSPACE'], OUT_FOR_DELIVERY: ['WORKSPACE'], CANCELLED: ['CUSTOMER', 'WORKSPACE'] },
  OUT_FOR_DELIVERY: { ACTIVE: ['WORKSPACE'] },
  ACTIVE: { RETURNED: ['WORKSPACE'], RETURN_PICKUP: ['WORKSPACE'] },
  RETURN_PICKUP: { RETURNED: ['WORKSPACE'] },
  RETURNED: { COMPLETED: ['WORKSPACE'] },
};

export function canRentalTransition(from: RentalStatus, to: RentalStatus, role: string): boolean {
  const who: Actor = role === 'CUSTOMER' ? 'CUSTOMER' : role === 'SYSTEM' ? 'SYSTEM' : 'WORKSPACE';
  return RENTAL_TRANSITIONS[from]?.[to]?.includes(who) ?? false;
}

export const RENTAL_STATUS_TITLE: Record<RentalStatus, string> = {
  REQUESTED: 'New rental request',
  CONFIRMED: 'Rental confirmed',
  REJECTED: 'Declined',
  OUT_FOR_DELIVERY: 'Out for delivery',
  ACTIVE: 'Rental active',
  RETURN_PICKUP: 'Pickup started',
  RETURNED: 'Returned · inspect',
  COMPLETED: 'Rental completed',
  CANCELLED: 'Cancelled',
};
