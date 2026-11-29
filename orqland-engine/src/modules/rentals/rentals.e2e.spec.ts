/**
 * Rentals end-to-end (Order lifecycle PDF "RENTAL — Seller workflow"): request → review → confirmed → handover
 * (customer pickup / seller delivery) → active → extension (approve / reject) → early closure → return (customer return /
 * seller pickup) → inspection (damage) → completed with the final amount; availability, OVERDUE with the delay.
 */
import { RentalJobs } from './jobs/rental-jobs';
import { appGet, gql, gqlError, SEED, sqlQuery, startE2eApp, stopE2eApp } from '../orders/testing/e2e-harness';

const R = `id rentalNumber status statusTitle mode units startAt endAt baseAmount extensionAmount lateFeeAmount damageAmount adjustmentAmount totalAmount finalAmount depositAmount
  isOverdue overdueMinutes remainingMinutes itemCondition actions pendingExtension { requestedEndAt additionalAmount status } rejectionReason cancellationReason`;
const act = async (user: string, name: string, type: string, input: Record<string, unknown>, fields = R) => (await gql(user, `mutation($i: ${type}!) { ${name}(input: $i) { ${fields} } }`, { i: input }))[name];
const day = 86_400_000;
const start = (days: number) => {
  const d = new Date(Date.now() + days * day);
  d.setUTCHours(10, 0, 0, 0);
  return d;
};
const request = (key: string, extra: Record<string, unknown> = {}) =>
  act(SEED.customer, 'requestRental', 'RequestRentalInput', {
    idempotencyKey: key,
    listingId: SEED.listingCamera,
    mode: 'SCHEDULED',
    startAt: start(2).toISOString(),
    endAt: new Date(start(2).getTime() + 3 * day).toISOString(),
    handoverMethod: 'CUSTOMER_PICKUP',
    returnMethod: 'CUSTOMER_RETURN',
    paymentMethod: 'COD',
    ...extra,
  });
const types = async (userId: string) => (await sqlQuery<{ type: string }>('select type from delivery_notifications where user_id = $1', [userId])).map((r) => r.type);

beforeAll(async () => {
  await startE2eApp();
  await act(SEED.owner, 'upsertRentalOffering', 'UpsertRentalOfferingInput', { listingId: SEED.listingCamera, rateUnit: 'DAY', depositAmount: '5000', lateFeePerUnit: '500', maxUnits: 14, isActive: true }, 'configured');
});
afterAll(stopE2eApp);

describe('Rental seller workflow', () => {
  let id: string;

  it('requests a rental: price per started day, deposit, and stock-limited availability', async () => {
    const r = await request('rnt-0000001');
    expect(r).toMatchObject({ status: 'REQUESTED', statusTitle: 'New rental request', units: 3, baseAmount: '4500.00', depositAmount: '5000.00', actions: ['CANCEL'] });
    expect((await request('rnt-0000001')).id).toBe(r.id);
    id = r.id;
    const items = (await gql(SEED.customer, `query { rentableItems(orqspaceId: "${SEED.orqspace}") { listingId rate stock } }`)).rentableItems;
    expect(items).toEqual([{ listingId: SEED.listingCamera, rate: '1500.00', stock: 2 }]);
    expect(await gqlError(SEED.customer, `mutation($i: RequestRentalInput!) { requestRental(input: $i) { id } }`, { i: { idempotencyKey: 'rnt-noaddr-01', listingId: SEED.listingCamera, mode: 'INSTANT', startAt: start(1).toISOString(), endAt: start(2).toISOString(), handoverMethod: 'SELLER_DELIVERY', returnMethod: 'CUSTOMER_RETURN', paymentMethod: 'COD' } })).toMatch(
      /address for delivery/,
    );
  });

  it('accepts after checking that a kit is free for the whole period', async () => {
    const other = await request('rnt-0000002', { quantity: 2 });
    expect((await act(SEED.owner, 'acceptRental', 'RentalActionInput', { rentalId: id })).status).toBe('CONFIRMED');
    // Only one of the two kits is left for overlapping dates.
    expect(await gqlError(SEED.owner, `mutation($i: RentalActionInput!) { acceptRental(input: $i) { id } }`, { i: { rentalId: other.id } })).toMatch(/already rented out/);
    expect((await act(SEED.owner, 'rejectRental', 'RentalReasonInput', { rentalId: other.id, reason: 'Both kits are booked that week' })).rejectionReason).toBe('Both kits are booked that week');
    expect(await types(SEED.customer)).toContain('RENTAL_UPDATE');
  });

  it('hands over (customer pickup) → active, with the remaining time', async () => {
    const r = await act(SEED.owner, 'confirmRentalHandover', 'RentalActionInput', { rentalId: id });
    expect(r).toMatchObject({ status: 'ACTIVE', statusTitle: 'Rental active', isOverdue: false });
    expect(r.remainingMinutes).toBeGreaterThan(4 * 1440);
    expect(r.actions).toEqual(expect.arrayContaining(['CONFIRM_RETURNED', 'CLOSE_EARLY']));
  });

  it('extension: the customer asks, the seller approves with the extra cost; a rejected one keeps the date', async () => {
    const asked = await act(SEED.customer, 'requestRentalExtension', 'RequestRentalExtensionInput', { rentalId: id, newEndAt: new Date(start(2).getTime() + 5 * day).toISOString(), note: 'Shoot extended' });
    expect(asked.pendingExtension).toMatchObject({ additionalAmount: '3000.00', status: 'PENDING' });
    expect(asked.actions).not.toContain('EXTEND');
    const approved = await act(SEED.owner, 'respondToRentalExtension', 'RespondToExtensionInput', { rentalId: id, approve: true });
    expect(approved).toMatchObject({ extensionAmount: '3000.00', totalAmount: '7500.00', pendingExtension: null });
    expect(new Date(approved.endAt).getTime()).toBe(start(2).getTime() + 5 * day);

    await act(SEED.customer, 'requestRentalExtension', 'RequestRentalExtensionInput', { rentalId: id, newEndAt: new Date(start(2).getTime() + 9 * day).toISOString() });
    const rejected = await act(SEED.owner, 'respondToRentalExtension', 'RespondToExtensionInput', { rentalId: id, approve: false, note: 'Booked by another customer' });
    expect(new Date(rejected.endAt).getTime()).toBe(start(2).getTime() + 5 * day);
    expect(rejected.extensionAmount).toBe('3000.00');
  });

  it('shows OVERDUE with the delay and notifies both sides once', async () => {
    await sqlQuery(`update rental_bookings set start_at = now() - interval '5 days', end_at = now() - interval '2 hours 5 minutes' where id = $1`, [id]);
    const r = (await gql(SEED.owner, `query($id: ID!) { orqspaceRental(rentalId: $id) { ${R} } }`, { id })).orqspaceRental;
    expect(r).toMatchObject({ isOverdue: true, overdueMinutes: 125, statusTitle: 'Overdue', remainingMinutes: null });
    expect((await gql(SEED.owner, `query { orqspaceRentals(filter: { orqspaceId: "${SEED.orqspace}", queue: OVERDUE }) { items { id } } }`)).orqspaceRentals.items).toEqual([{ id }]);
    expect(await appGet(RentalJobs).notifyOverdue()).toBe(1);
    expect(await appGet(RentalJobs).notifyOverdue()).toBe(0);
  });

  it('return → inspection with damage → completed with the final amount (late fee included)', async () => {
    const returned = await act(SEED.owner, 'confirmRentalReturn', 'ConfirmRentalReturnInput', { rentalId: id });
    expect(returned).toMatchObject({ status: 'RETURNED', lateFeeAmount: '500.00', actions: ['INSPECT', 'MARK_PAID'] });
    expect(await gqlError(SEED.owner, `mutation($i: InspectRentalInput!) { inspectRental(input: $i) { id } }`, { i: { rentalId: id, condition: 'DAMAGED', damageAmount: '1200' } })).toMatch(/Describe the damage/);
    const done = await act(SEED.owner, 'inspectRental', 'InspectRentalInput', { rentalId: id, condition: 'DAMAGED', damageAmount: '1200', notes: 'Scratched lens hood' });
    // base 4500 (3 days, before the dates were moved for the test) + extension 3000 + late fee 500 + damage 1200
    expect(done).toMatchObject({ status: 'COMPLETED', itemCondition: 'DAMAGED', damageAmount: '1200.00', finalAmount: '9200.00', totalAmount: '9200.00' });
    const summary = (await gql(SEED.owner, `query { orqspaceRentalSummary(orqspaceId: "${SEED.orqspace}") { totalRevenue overdue tabs { queue count } } }`)).orqspaceRentalSummary;
    expect(summary).toMatchObject({ totalRevenue: '9200.00', overdue: 0 });
  });
});

describe('Seller delivery, early closure and seller pickup', () => {
  it('delivers, closes early with a refund for unused days, collects, and completes', async () => {
    const r = await request('rnt-0000003', {
      mode: 'INSTANT',
      startAt: start(20).toISOString(),
      endAt: new Date(start(20).getTime() + 6 * day).toISOString(),
      handoverMethod: 'SELLER_DELIVERY',
      returnMethod: 'SELLER_PICKUP',
      addressId: SEED.address,
    });
    expect(r.baseAmount).toBe('9000.00');
    await act(SEED.owner, 'acceptRental', 'RentalActionInput', { rentalId: r.id });
    expect(await gqlError(SEED.owner, `mutation($i: RentalActionInput!) { confirmRentalHandover(input: $i) { id } }`, { i: { rentalId: r.id } })).toMatch(/Start the delivery first/);
    expect((await act(SEED.owner, 'startRentalDelivery', 'RentalActionInput', { rentalId: r.id })).status).toBe('OUT_FOR_DELIVERY');
    await act(SEED.owner, 'confirmRentalHandover', 'RentalActionInput', { rentalId: r.id });
    // Pretend the rental started 2 days ago and the customer wants to close early.
    await sqlQuery(`update rental_bookings set start_at = now() - interval '2 days', end_at = now() + interval '4 days', handed_over_at = now() - interval '2 days' where id = $1`, [r.id]);
    const early = await act(SEED.customer, 'requestEarlyRentalReturn', 'RentalActionInput', { rentalId: r.id, note: 'Done with the shoot' });
    expect(early.actions).not.toContain('CLOSE_EARLY');
    expect(await types(SEED.owner)).toContain('RENTAL_UPDATE');
    expect((await act(SEED.owner, 'startRentalReturnPickup', 'RentalActionInput', { rentalId: r.id })).status).toBe('RETURN_PICKUP');
    const back = await act(SEED.owner, 'confirmRentalReturn', 'ConfirmRentalReturnInput', { rentalId: r.id });
    expect(back).toMatchObject({ status: 'RETURNED', adjustmentAmount: '-4500.00', lateFeeAmount: '0.00' }); // 6 billed, 3 used (2 days + a bit)
    const done = await act(SEED.owner, 'inspectRental', 'InspectRentalInput', { rentalId: r.id, condition: 'GOOD' });
    expect(done).toMatchObject({ status: 'COMPLETED', finalAmount: '4500.00' });
  });

  it('the customer can cancel before the handover', async () => {
    const r = await request('rnt-0000004', { startAt: start(40).toISOString(), endAt: new Date(start(40).getTime() + day).toISOString() });
    expect(await act(SEED.customer, 'cancelMyRental', 'RentalReasonInput', { rentalId: r.id, reason: 'Found one locally' })).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Found one locally' });
  });
});
