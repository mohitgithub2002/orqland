import { billableUnits, canRentalTransition, chargesOnReturn } from './rental-pricing';

const start = new Date('2026-12-01T10:00:00Z');
const day = 86_400_000;

describe('rental pricing', () => {
  it('bills started units, with a minimum', () => {
    expect(billableUnits(start, new Date(start.getTime() + day), 'DAY')).toBe(1);
    expect(billableUnits(start, new Date(start.getTime() + day + 3_600_000), 'DAY')).toBe(2);
    expect(billableUnits(start, new Date(start.getTime() + 30 * 60_000), 'HOUR', 2)).toBe(2);
  });

  it('refunds unused days on early closure', () => {
    const r = chargesOnReturn({ startAt: start, endAt: new Date(start.getTime() + 5 * day), returnedAt: new Date(start.getTime() + 2 * day - 1), unit: 'DAY', minUnits: 1, ratePaise: 150000, lateFeePerUnitPaise: 50000, quantity: 1, earlyClosure: true });
    expect(r).toEqual({ lateFeePaise: 0, earlyClosurePaise: -3 * 150000 });
  });

  it('charges a late fee per started unit after the due time (1 minute grace)', () => {
    const end = new Date(start.getTime() + 2 * day);
    expect(chargesOnReturn({ startAt: start, endAt: end, returnedAt: new Date(end.getTime() + 30_000), unit: 'DAY', minUnits: 1, ratePaise: 1, lateFeePerUnitPaise: 50000, quantity: 2, earlyClosure: false }).lateFeePaise).toBe(0);
    expect(chargesOnReturn({ startAt: start, endAt: end, returnedAt: new Date(end.getTime() + 26 * 3_600_000), unit: 'DAY', minUnits: 1, ratePaise: 1, lateFeePerUnitPaise: 50000, quantity: 2, earlyClosure: false }).lateFeePaise).toBe(2 * 50000 * 2);
  });

  it('follows the seller workflow', () => {
    expect(canRentalTransition('REQUESTED', 'CONFIRMED', 'WORKSPACE')).toBe(true);
    expect(canRentalTransition('REQUESTED', 'CONFIRMED', 'CUSTOMER')).toBe(false);
    expect(canRentalTransition('CONFIRMED', 'CANCELLED', 'CUSTOMER')).toBe(true);
    expect(canRentalTransition('ACTIVE', 'CANCELLED', 'CUSTOMER')).toBe(false);
    expect(canRentalTransition('RETURNED', 'COMPLETED', 'WORKSPACE')).toBe(true);
  });
});
