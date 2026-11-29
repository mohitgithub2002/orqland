import { canBookingTransition, nextServiceStep } from './booking-flows';

describe('service booking flows (Order lifecycle PDF — SERVICE)', () => {
  it('follows prepare → ready → service at the provider’s location', () => {
    expect(nextServiceStep('AT_PROVIDER_LOCATION', 'CONFIRMED')).toBe('PREPARING');
    expect(nextServiceStep('AT_PROVIDER_LOCATION', 'PREPARING')).toBe('READY');
    expect(nextServiceStep('AT_PROVIDER_LOCATION', 'READY')).toBe('IN_PROGRESS');
    expect(nextServiceStep('AT_PROVIDER_LOCATION', 'IN_PROGRESS')).toBe('COMPLETED');
    expect(nextServiceStep('AT_PROVIDER_LOCATION', 'COMPLETED')).toBeNull();
  });

  it('adds travel and arrival at the customer’s location', () => {
    expect(['CONFIRMED', 'PREPARING', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS'].map((s) => nextServiceStep('AT_CUSTOMER_LOCATION', s as never))).toEqual([
      'PREPARING',
      'TRAVELLING',
      'ARRIVED',
      'IN_PROGRESS',
      'COMPLETED',
    ]);
  });

  it('goes straight to the service for dine-in and consulting', () => {
    expect(nextServiceStep('DINE_IN', 'CONFIRMED')).toBe('IN_PROGRESS');
    expect(nextServiceStep('CONSULTING', 'CONFIRMED')).toBe('IN_PROGRESS');
    expect(canBookingTransition('DINE_IN', 'CONFIRMED', 'PREPARING', 'WORKSPACE')).toBe(false);
  });

  it('lets only the workspace accept or reject, and either side propose a new time', () => {
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'PENDING', 'CONFIRMED', 'WORKSPACE')).toBe(true);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'PENDING', 'CONFIRMED', 'CUSTOMER')).toBe(false);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'PENDING', 'REJECTED', 'CUSTOMER')).toBe(false);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'PENDING', 'TIME_PROPOSED', 'CUSTOMER')).toBe(true);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'CONFIRMED', 'TIME_PROPOSED', 'CUSTOMER')).toBe(true);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'TIME_PROPOSED', 'CONFIRMED', 'CUSTOMER')).toBe(true);
  });

  it('never lets the customer move the service steps, and cancellations stop once the service starts', () => {
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'CONFIRMED', 'PREPARING', 'CUSTOMER')).toBe(false);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'IN_PROGRESS', 'CANCELLED', 'WORKSPACE')).toBe(false);
    expect(canBookingTransition('AT_PROVIDER_LOCATION', 'PREPARING', 'CANCELLED', 'CUSTOMER')).toBe(false);
  });

  it('moves session participants with the session', () => {
    expect(canBookingTransition('WORKSHOP', 'CONFIRMED', 'IN_PROGRESS', 'SYSTEM')).toBe(true);
    expect(canBookingTransition('ONLINE', 'IN_PROGRESS', 'COMPLETED', 'SYSTEM')).toBe(true);
  });
});
