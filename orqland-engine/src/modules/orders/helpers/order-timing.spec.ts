import { orderTiming } from './order-timing';

const base = {
  orderStatus: 'PREPARING' as const,
  requestedFulfilment: 'DELIVERY',
  fulfilmentMethod: null,
  deliveryAddressSnapshot: { city: 'Chennai' },
  scheduledFor: null,
  expectedCompletionAt: new Date('2026-11-28T10:30:00Z'),
  readyAt: null,
  completedAt: null,
  deliveredAt: null,
};

describe('orderTiming (remaining time / "Delayed by X minutes")', () => {
  it('counts down to the promised completion', () => {
    const t = orderTiming(base, new Date('2026-11-28T10:12:30Z'));
    expect(t).toMatchObject({ remainingMinutes: 18, delayMinutes: 0, isDelayed: false });
  });

  it('reports the delay in whole minutes once the promise has passed, and keeps growing', () => {
    expect(orderTiming(base, new Date('2026-11-28T10:45:10Z'))).toMatchObject({ remainingMinutes: null, delayMinutes: 15, isDelayed: true });
    expect(orderTiming({ ...base, orderStatus: 'OUT_FOR_DELIVERY' }, new Date('2026-11-28T11:00:00Z')).delayMinutes).toBe(30);
  });

  it('freezes the delay at delivery', () => {
    const delivered = { ...base, orderStatus: 'DELIVERED' as const, completedAt: new Date('2026-11-28T10:41:00Z') };
    expect(orderTiming(delivered, new Date('2026-11-28T15:00:00Z'))).toMatchObject({ delayMinutes: 11, remainingMinutes: null });
  });

  it('measures pickup orders until they are ready for collection', () => {
    const pickup = { ...base, requestedFulfilment: 'PICKUP', deliveryAddressSnapshot: null, orderStatus: 'AWAITING_CUSTOMER_PICKUP' as const, readyAt: new Date('2026-11-28T10:20:00Z') };
    expect(orderTiming(pickup, new Date('2026-11-28T12:00:00Z'))).toMatchObject({ delayMinutes: 0, isDelayed: false, remainingMinutes: null });
  });

  it('uses the scheduled time as the target for scheduled orders, even before preparation starts', () => {
    const scheduled = { ...base, orderStatus: 'ACCEPTED' as const, expectedCompletionAt: null, scheduledFor: new Date('2026-11-28T18:00:00Z') };
    expect(orderTiming(scheduled, new Date('2026-11-28T17:00:00Z')).remainingMinutes).toBe(60);
    expect(orderTiming(scheduled, new Date('2026-11-28T18:07:00Z')).delayMinutes).toBe(7);
  });

  it('has no target before preparation starts for ASAP orders, and none for cancelled orders', () => {
    expect(orderTiming({ ...base, orderStatus: 'ACCEPTED', expectedCompletionAt: null }).targetAt).toBeNull();
    expect(orderTiming({ ...base, orderStatus: 'CANCELLED' }, new Date('2026-11-28T12:00:00Z')).isDelayed).toBe(false);
  });
});
