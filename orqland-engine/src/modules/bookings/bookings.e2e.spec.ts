/**
 * Service bookings end-to-end (Order lifecycle PDF "SERVICE" 1–7 and the Figma booking cards): predefined slots and
 * requests for every appointment type, date/time proposals both ways, customer reschedules (workspace accepts /
 * declines), the per-type service steps with the remaining-time and support-window timers, expiry, no-shows, and
 * event / workshop / online sessions with reminders and the mandatory meeting link.
 */
import { BookingJobs } from './jobs/booking-jobs';
import { appGet, gql, gqlError, SEED, sqlQuery, startE2eApp, stopE2eApp } from '../orders/testing/e2e-harness';

const B = `id bookingNumber status statusTitle mode serviceType guests totalAmount paymentStatus scheduledStart scheduledEnd requestedStart requestedEnd proposedStart proposedByRole
  proposalStatus distanceKm travelMinutes customerArrivedAt remainingMinutes progress delayMinutes supportWindowEndsAt nextStep nextStepLabel nextStepOpensAt actions rejectionReason cancellationReason meetingLink navigationUrl`;
const act = async (user: string, name: string, type: string, input: Record<string, unknown>, fields = B) => (await gql(user, `mutation($i: ${type}!) { ${name}(input: $i) { ${fields} } }`, { i: input }))[name];
const ws = (name: string, input: Record<string, unknown>, type = 'BookingActionInput') => act(SEED.owner, name, type, input);
const booking = async (id: string) => (await gql(SEED.owner, `query($id: ID!) { orqspaceBooking(bookingId: $id) { ${B} events { toStatus actorRole } } }`, { id })).orqspaceBooking;
const mine = async (id: string) => (await gql(SEED.customer, `query($id: ID!) { myServiceBooking(bookingId: $id) { ${B} } }`, { id })).myServiceBooking;
const queue = async (q: string) =>
  (await gql(SEED.owner, `query($f: OrqspaceBookingsFilterInput!) { orqspaceBookings(filter: $f) { items { id } } }`, { f: { orqspaceId: SEED.orqspace, queue: q, pageSize: 100 } })).orqspaceBookings.items.map(
    (b: { id: string }) => b.id,
  );
const types = async (userId: string) => (await sqlQuery<{ type: string }>('select type from delivery_notifications where user_id = $1', [userId])).map((r) => r.type);
const at = (hoursFromNow: number, minute = 0) => {
  const d = new Date(Date.now() + hoursFromNow * 3_600_000);
  d.setUTCMinutes(minute, 0, 0);
  return d;
};
const book = (key: string, input: Record<string, unknown>) => act(SEED.customer, 'bookService', 'BookServiceInput', { idempotencyKey: key, paymentMethod: 'COD', guests: 1, ...input });

beforeAll(async () => {
  await startE2eApp();
  await gql(SEED.owner, `mutation($i: UpdateDeliverySettingsInput!) { updateOrqspaceDeliverySettings(input: $i) { readyForAgentDispatch } }`, {
    i: { orqspaceId: SEED.orqspace, pickupLat: 13.0827, pickupLng: 80.2707, pickupAddress: { doorNo: '2nd Floor', street: 'City Center Building, MG Road', city: 'Chennai', pincode: '600002' } },
  });
});
afterAll(stopE2eApp);

describe('Service set-up', () => {
  it('lists SERVICE listings to configure and lets only the workspace configure them', async () => {
    const list = (await gql(SEED.owner, `query { orqspaceServiceOfferings(orqspaceId: "${SEED.orqspace}") { listingId title configured price } }`)).orqspaceServiceOfferings;
    expect(list.find((o: { listingId: string }) => o.listingId === SEED.listingHair)).toMatchObject({ title: 'Hair Cut & Colouring', configured: false, price: '1499.00' });
    expect(await gqlError(SEED.customer, `mutation($i: UpsertServiceOfferingInput!) { upsertServiceOffering(input: $i) { listingId } }`, { i: { listingId: SEED.listingHair, serviceType: 'DINE_IN' } })).toMatch(/do not manage/);
    const setups: [string, string, Record<string, unknown>][] = [
      [SEED.listingHair, 'AT_PROVIDER_LOCATION', { durationMinutes: 60, supportWindowHours: 24 }],
      [SEED.listingService, 'AT_CUSTOMER_LOCATION', { durationMinutes: 30, allowSlotBooking: false, serviceRadiusKm: 40 }],
      [SEED.listingDinner, 'DINE_IN', { durationMinutes: 90, maxGuests: 6, priceUnit: 'PER_PERSON' }],
      [SEED.listingConsult, 'CONSULTING', { durationMinutes: 30, priceUnit: 'PER_BOOKING' }],
      [SEED.listingWorkshop, 'WORKSHOP', {}],
      [SEED.listingYoga, 'ONLINE', {}],
    ];
    for (const [listingId, serviceType, extra] of setups) {
      const o = await act(SEED.owner, 'upsertServiceOffering', 'UpsertServiceOfferingInput', { listingId, serviceType, isActive: true, ...extra }, 'serviceType configured isActive');
      expect(o).toEqual({ serviceType, configured: true, isActive: true });
    }
    expect((await gql(SEED.customer, `query { bookableServices(orqspaceId: "${SEED.orqspace}") { listingId } }`)).bookableServices).toHaveLength(6);
  });

  it('"New service" creates the listing and how it is booked in one step (dine-in defaults to several seats)', async () => {
    const input = { orqspaceId: SEED.orqspace, title: 'Chef’s table', price: 1200, serviceType: 'DINE_IN', durationMinutes: 120 };
    expect(await gqlError(SEED.customer, `mutation($i: CreateServiceInput!) { createService(input: $i) { listingId } }`, { i: input })).toMatch(/do not manage/);
    const o = await act(SEED.owner, 'createService', 'CreateServiceInput', input, 'title price serviceType durationMinutes maxGuests allowSlotBooking allowRequests isActive configured');
    expect(o).toEqual({ title: 'Chef’s table', price: '1200.00', serviceType: 'DINE_IN', durationMinutes: 120, maxGuests: 10, allowSlotBooking: true, allowRequests: false, isActive: true, configured: true });
    expect((await gql(SEED.customer, `query { bookableServices(orqspaceId: "${SEED.orqspace}") { title } }`)).bookableServices.map((s: { title: string }) => s.title)).toContain('Chef’s table');
  });
});

describe('1A · At your location — predefined slot booking', () => {
  let id: string;

  it('publishes slots; a slot booking holds the slot and waits for acceptance', async () => {
    const t1 = at(26);
    const t2 = at(27);
    const slots = await act(SEED.owner, 'createServiceSlots', 'CreateServiceSlotsInput', { listingId: SEED.listingHair, startTimes: [t1.toISOString(), t2.toISOString()], capacity: 1 }, 'id startsAt endsAt available');
    expect(slots).toHaveLength(2);
    expect(new Date(slots[0].endsAt).getTime() - new Date(slots[0].startsAt).getTime()).toBe(60 * 60_000);
    const open = (await gql(SEED.customer, `query($l: ID!, $f: DateTime!, $t: DateTime!) { serviceSlots(listingId: $l, from: $f, to: $t) { id } }`, { l: SEED.listingHair, f: new Date().toISOString(), t: at(48).toISOString() })).serviceSlots;
    expect(open).toHaveLength(2);

    const first = await book('bkg-slot-0001', { listingId: SEED.listingHair, slotId: slots[0].id });
    expect(first).toMatchObject({ status: 'PENDING', mode: 'SLOT', serviceType: 'AT_PROVIDER_LOCATION', totalAmount: '1499.00', statusTitle: 'Booking request' });
    expect((await book('bkg-slot-0001', { listingId: SEED.listingHair, slotId: slots[0].id })).id).toBe(first.id); // idempotent
    expect(await gqlError(SEED.customer, `mutation($i: BookServiceInput!) { bookService(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-slot-0002', paymentMethod: 'COD', guests: 1, listingId: SEED.listingHair, slotId: slots[0].id } })).toMatch(
      /just been taken/,
    );
    // A day away: Upcoming (answer it from there); it reaches New only within the hour.
    expect(await queue('UPCOMING')).toContain(first.id);
    expect(await queue('REQUESTS')).not.toContain(first.id);
    expect(await types(SEED.owner)).toContain('BOOKING_UPDATE');
    id = first.id;
  });

  it('accepts, then prepare → ready → customer arrived → service in progress → completed (paid)', async () => {
    const accepted = await ws('acceptBooking', { bookingId: id });
    expect(accepted).toMatchObject({ status: 'CONFIRMED', statusTitle: 'Upcoming', nextStep: 'PREPARING', nextStepLabel: 'Start preparation' });
    expect(accepted.actions).not.toContain('ARRIVED'); // "Customer arrived" is a notification for the workspace, not a button
    expect(await queue('UPCOMING')).toContain(id);
    expect(await queue('TODAY')).not.toContain(id);
    expect(await gqlError(SEED.owner, `mutation($i: BookingActionInput!) { startBookingService(input: $i) { id } }`, { i: { bookingId: id } })).toMatch(/cannot move to in progress/);
    // Preparation opens one hour before the booking.
    expect(await gqlError(SEED.owner, `mutation($i: StartBookingPreparationInput!) { startBookingPreparation(input: $i) { id } }`, { i: { bookingId: id } })).toMatch(/from 60 minutes before/);
    await sqlQuery(`update service_bookings set scheduled_start = now() + interval '50 minutes', scheduled_end = now() + interval '110 minutes' where id = $1`, [id]);
    // Within the hour: out of Upcoming, into Processing.
    expect(await queue('UPCOMING')).not.toContain(id);
    expect(await queue('TODAY')).toContain(id);
    expect(await act(SEED.owner, 'startBookingPreparation', 'StartBookingPreparationInput', { bookingId: id, preparationMinutes: 10 })).toMatchObject({ status: 'PREPARING', statusTitle: 'Getting ready', nextStep: 'READY' });
    expect(await ws('markBookingReady', { bookingId: id })).toMatchObject({ status: 'READY', statusTitle: 'Waiting for customer' });
    expect((await act(SEED.customer, 'markArrivedForBooking', 'BookingActionInput', { bookingId: id })).customerArrivedAt).not.toBeNull();
    expect((await booking(id)).statusTitle).toBe('Customer arrived');
    expect(await types(SEED.owner)).toContain('BOOKING_UPDATE');
    const started = await ws('startBookingService', { bookingId: id });
    expect(started).toMatchObject({ status: 'IN_PROGRESS', statusTitle: 'Service in-progress', remainingMinutes: 60 });
    expect(started.progress).toBeLessThan(0.05);
    await sqlQuery(`update service_bookings set service_started_at = now() - interval '40 minutes' where id = $1`, [id]);
    expect((await booking(id)).remainingMinutes).toBe(20); // "Remaining time: 20 min"
    const done = await act(SEED.owner, 'completeBookingService', 'CompleteBookingInput', { bookingId: id, paymentCollected: true });
    expect(done).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID', nextStep: null });
    expect(Math.abs(new Date(done.supportWindowEndsAt).getTime() - (Date.now() + 24 * 3_600_000))).toBeLessThan(10_000);
    expect((await booking(id)).events.map((e: { toStatus: string }) => e.toStatus)).toEqual(['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'IN_PROGRESS', 'COMPLETED']);
  });
});

describe('2B · At the customer’s location — instant request with date & time proposals', () => {
  let id: string;

  it('requests a window, computes the distance, and negotiates the time both ways', async () => {
    const from = at(30, 0);
    const to = new Date(from.getTime() + 5 * 3_600_000);
    const req = await book('bkg-req-0001', { listingId: SEED.listingService, requestedStart: from.toISOString(), requestedEnd: to.toISOString(), addressId: SEED.address });
    expect(req).toMatchObject({ status: 'PENDING', mode: 'REQUEST', serviceType: 'AT_CUSTOMER_LOCATION' });
    expect(Number(req.distanceKm)).toBeGreaterThan(6);
    expect(req.travelMinutes).toBeGreaterThan(10);
    expect(new Date(req.requestedEnd).getTime()).toBe(to.getTime());
    expect(await gqlError(SEED.customer, `mutation($i: BookServiceInput!) { bookService(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-req-noaddr', paymentMethod: 'COD', guests: 1, listingId: SEED.listingService, requestedStart: from.toISOString() } })).toMatch(
      /address where the service should happen/,
    );
    id = req.id;

    const proposed = await act(SEED.owner, 'proposeBookingTime', 'ProposeBookingTimeInput', { bookingId: id, start: at(31, 0).toISOString(), note: 'We are free at this time' });
    expect(proposed).toMatchObject({ status: 'TIME_PROPOSED', proposedByRole: 'WORKSPACE', proposalStatus: 'PENDING' });
    expect(proposed.actions).not.toContain('ACCEPT_PROPOSAL');
    expect((await mine(id)).actions).toEqual(expect.arrayContaining(['ACCEPT_PROPOSAL', 'DECLINE_PROPOSAL', 'PROPOSE', 'CANCEL']));
    expect(await gqlError(SEED.owner, `mutation($i: RespondToProposalInput!) { respondToCustomerProposal(input: $i) { id } }`, { i: { bookingId: id, accept: true } })).toMatch(/Waiting for the other side/);

    // The customer proposes another time; the workspace accepts it → booking confirmed.
    const counter = await act(SEED.customer, 'proposeMyBookingTime', 'ProposeBookingTimeInput', { bookingId: id, start: at(32, 0).toISOString() });
    expect(counter).toMatchObject({ status: 'TIME_PROPOSED', proposedByRole: 'CUSTOMER' });
    const confirmed = await act(SEED.owner, 'respondToCustomerProposal', 'RespondToProposalInput', { bookingId: id, accept: true });
    expect(confirmed).toMatchObject({ status: 'CONFIRMED', proposalStatus: 'ACCEPTED', nextStep: 'PREPARING' });
    expect(new Date(confirmed.scheduledStart).getTime()).toBe(at(32, 0).getTime());
    expect(new Date(confirmed.scheduledEnd).getTime() - new Date(confirmed.scheduledStart).getTime()).toBe(30 * 60_000);
  });

  it('assigns a person, then prepare → travel → arrived (no GPS check) → service → completed', async () => {
    // Travel only after preparation has started.
    expect(await gqlError(SEED.owner, `mutation($i: BookingActionInput!) { startBookingTravel(input: $i) { id } }`, { i: { bookingId: id } })).toMatch(/cannot move to travelling/);
    await sqlQuery(`update service_bookings set scheduled_start = now() + interval '30 minutes', scheduled_end = now() + interval '60 minutes' where id = $1`, [id]);
    await act(SEED.owner, 'startBookingPreparation', 'StartBookingPreparationInput', { bookingId: id });
    expect(await gqlError(SEED.owner, `mutation($i: BookingActionInput!) { startBookingTravel(input: $i) { id } }`, { i: { bookingId: id } })).toMatch(/Assign the person/);
    const before = await booking(id);
    expect(before.actions).toContain('ASSIGN_STAFF');
    expect(before.navigationUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
    const assigned = await act(SEED.owner, 'assignBookingStaff', 'AssignBookingStaffInput', { bookingId: id, name: 'Suresh', phone: '+919811112222' }, 'assignedStaffName assignedStaffPhone');
    expect(assigned).toEqual({ assignedStaffName: 'Suresh', assignedStaffPhone: '+919811112222' });
    expect(await ws('startBookingTravel', { bookingId: id })).toMatchObject({ status: 'TRAVELLING', statusTitle: 'On the way', nextStepLabel: 'Arrived at customer location' });
    expect(await ws('markArrivedAtCustomer', { bookingId: id })).toMatchObject({ status: 'ARRIVED', nextStep: 'IN_PROGRESS' });
    await ws('startBookingService', { bookingId: id });
    expect(await act(SEED.owner, 'completeBookingService', 'CompleteBookingInput', { bookingId: id })).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PENDING', actions: ['MARK_PAID'] });
    expect((await ws('markBookingPaid', { bookingId: id })).paymentStatus).toBe('PAID');
    expect(await types(SEED.customer)).toContain('BOOKING_UPDATE');
  });
});

describe('Customer reschedule requests (workspace accepts / declines)', () => {
  it('keeps the original time when the workspace declines, and moves it when it accepts', async () => {
    const start = at(40, 0);
    const b = await book('bkg-consult-01', { listingId: SEED.listingConsult, requestedStart: start.toISOString() });
    expect(b.totalAmount).toBe('800.00'); // per booking
    await ws('acceptBooking', { bookingId: b.id });
    const ask = await act(SEED.customer, 'proposeMyBookingTime', 'ProposeBookingTimeInput', { bookingId: b.id, start: at(44, 0).toISOString(), note: 'Running late from work' });
    expect(ask).toMatchObject({ status: 'TIME_PROPOSED', proposedByRole: 'CUSTOMER' });
    expect((await booking(b.id)).actions).toEqual(expect.arrayContaining(['ACCEPT_PROPOSAL', 'DECLINE_PROPOSAL']));
    const declined = await act(SEED.owner, 'respondToCustomerProposal', 'RespondToProposalInput', { bookingId: b.id, accept: false, note: 'Fully booked then' });
    expect(declined).toMatchObject({ status: 'CONFIRMED', proposalStatus: 'DECLINED' });
    expect(new Date(declined.scheduledStart).getTime()).toBe(start.getTime());

    await act(SEED.customer, 'proposeMyBookingTime', 'ProposeBookingTimeInput', { bookingId: b.id, start: at(45, 0).toISOString() });
    const moved = await act(SEED.owner, 'respondToCustomerProposal', 'RespondToProposalInput', { bookingId: b.id, accept: true });
    expect(new Date(moved.scheduledStart).getTime()).toBe(at(45, 0).getTime());

    // Consulting goes straight to the consultation (no preparation step).
    expect(await gqlError(SEED.owner, `mutation($i: StartBookingPreparationInput!) { startBookingPreparation(input: $i) { id } }`, { i: { bookingId: b.id } })).toMatch(/cannot move to preparing/);
    expect((await booking(b.id)).nextStepLabel).toBe('Start consultation');

    // The confirmed time is shown as unavailable and cannot be requested by someone else.
    const busy = (await gql(SEED.customer, `query($l: ID!, $f: DateTime!, $t: DateTime!) { serviceBusyTimes(listingId: $l, from: $f, to: $t) { start end } }`, { l: SEED.listingConsult, f: at(44).toISOString(), t: at(46).toISOString() })).serviceBusyTimes;
    expect(busy).toEqual([{ start: at(45, 0).toISOString(), end: new Date(at(45, 0).getTime() + 30 * 60_000).toISOString() }]);
    expect(await gqlError(SEED.customer, `mutation($i: BookServiceInput!) { bookService(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-consult-clash', paymentMethod: 'COD', guests: 1, listingId: SEED.listingConsult, requestedStart: at(45, 15).toISOString() } })).toMatch(
      /already booked/,
    );
  });

  it('frees the old slot when a slot booking moves to another time', async () => {
    const [slot] = await act(SEED.owner, 'createServiceSlots', 'CreateServiceSlotsInput', { listingId: SEED.listingHair, startTimes: [at(50).toISOString()], capacity: 1 }, 'id');
    const b = await book('bkg-slot-move', { listingId: SEED.listingHair, slotId: slot.id });
    await ws('acceptBooking', { bookingId: b.id });
    await act(SEED.customer, 'proposeMyBookingTime', 'ProposeBookingTimeInput', { bookingId: b.id, start: at(52).toISOString() });
    await act(SEED.owner, 'respondToCustomerProposal', 'RespondToProposalInput', { bookingId: b.id, accept: true });
    const [row] = await sqlQuery<{ booked: number }>('select booked from service_slots where id = $1', [slot.id]);
    expect(row.booked).toBe(0);
  });
});

describe('3A · Dine-in, rejection, cancellation, expiry and no-show', () => {
  it('dine-in: seats per slot × price, customer arrival, then straight to the service', async () => {
    const [slot] = await act(SEED.owner, 'createServiceSlots', 'CreateServiceSlotsInput', { listingId: SEED.listingDinner, startTimes: [at(60).toISOString()], capacity: 6 }, 'id');
    expect(await gqlError(SEED.customer, `mutation($i: BookServiceInput!) { bookService(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-dine-noslot', paymentMethod: 'COD', guests: 2, listingId: SEED.listingDinner, requestedStart: at(60).toISOString() } })).toMatch(
      /time slot and the number of seats/,
    );
    const b = await book('bkg-dine-0001', { listingId: SEED.listingDinner, slotId: slot.id, guests: 4 });
    expect(b.totalAmount).toBe('9996.00');
    expect(b.status).toBe('CONFIRMED'); // seats are confirmed straight away, no approval
    expect(await gqlError(SEED.customer, `mutation($i: BookServiceInput!) { bookService(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-dine-0002', paymentMethod: 'COD', guests: 3, listingId: SEED.listingDinner, slotId: slot.id } })).toMatch(
      /Not enough seats left/,
    );
    await act(SEED.customer, 'markArrivedForBooking', 'BookingActionInput', { bookingId: b.id });
    expect(await ws('startBookingService', { bookingId: b.id })).toMatchObject({ status: 'IN_PROGRESS', remainingMinutes: 90 });
  });

  it('a rejection reason reaches the customer; the customer can cancel a confirmed booking', async () => {
    const r = await book('bkg-reject-01', { listingId: SEED.listingConsult, requestedStart: at(70).toISOString() });
    // An unanswered request moves from Upcoming to New once it is within the hour.
    await sqlQuery(`update service_bookings set requested_start = now() + interval '40 minutes', requested_end = now() + interval '70 minutes' where id = $1`, [r.id]);
    expect(await queue('REQUESTS')).toContain(r.id);
    expect(await queue('UPCOMING')).not.toContain(r.id);
    await act(SEED.owner, 'rejectBooking', 'BookingReasonInput', { bookingId: r.id, reason: 'The doctor is on leave that week' });
    expect(await mine(r.id)).toMatchObject({ status: 'REJECTED', rejectionReason: 'The doctor is on leave that week' });

    const c = await book('bkg-cancel-01', { listingId: SEED.listingConsult, requestedStart: at(72).toISOString() });
    await ws('acceptBooking', { bookingId: c.id });
    expect(await act(SEED.customer, 'cancelMyServiceBooking', 'BookingReasonInput', { bookingId: c.id, reason: 'Plans changed' })).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Plans changed' });
    expect(await queue('CANCELLED')).toEqual(expect.arrayContaining([r.id, c.id]));
  });

  it('expires unanswered requests and records no-shows after the grace period', async () => {
    const e = await book('bkg-expire-01', { listingId: SEED.listingConsult, requestedStart: at(80).toISOString() });
    await sqlQuery(`update service_bookings set requested_start = now() - interval '5 minutes', requested_end = now() + interval '25 minutes' where id = $1`, [e.id]);
    expect(await appGet(BookingJobs).expireUnanswered()).toBeGreaterThanOrEqual(1);
    expect((await mine(e.id)).status).toBe('EXPIRED');

    const n = await book('bkg-noshow-01', { listingId: SEED.listingConsult, requestedStart: at(82).toISOString() });
    await ws('acceptBooking', { bookingId: n.id });
    await sqlQuery(`update service_bookings set scheduled_start = now() - interval '5 minutes' where id = $1`, [n.id]);
    expect(await gqlError(SEED.owner, `mutation($i: BookingActionInput!) { markBookingNoShow(input: $i) { id } }`, { i: { bookingId: n.id } })).toMatch(/Wait 15 minutes/);
    expect((await booking(n.id)).delayMinutes).toBe(5);
    await sqlQuery(`update service_bookings set scheduled_start = now() - interval '20 minutes' where id = $1`, [n.id]);
    expect((await ws('markBookingNoShow', { bookingId: n.id })).status).toBe('NO_SHOW');
  });

  it('summarises sales and the queues', async () => {
    const s = (await gql(SEED.owner, `query { orqspaceBookingSummary(orqspaceId: "${SEED.orqspace}") { totalSales completed ongoing requests tabs { queue count } } }`)).orqspaceBookingSummary;
    expect(Number(s.totalSales)).toBe(1499 + 590);
    expect(s.completed).toBe(2);
    expect(s.ongoing).toBeGreaterThanOrEqual(1);
    expect(s.tabs.map((t: { queue: string }) => t.queue)).toEqual(['ALL', 'REQUESTS', 'UPCOMING', 'TODAY', 'ONGOING', 'COMPLETED', 'CANCELLED']);
  });
});

describe('5–7 · Sessions: workshop and online', () => {
  const S = `id status booked available actions meetingLinkMissing meetingLinkSentAt remindersSentAt`;
  const sess = (name: string, input: Record<string, unknown>, type = 'SessionActionInput') => act(SEED.owner, name, type, input, S);

  it('workshop: created → published → seats booked → preparation → reminders → start → complete', async () => {
    const s = await act(SEED.owner, 'createServiceSession', 'CreateServiceSessionInput', { listingId: SEED.listingWorkshop, startsAt: at(48).toISOString(), endsAt: at(50).toISOString(), capacity: 3 }, `${S} seatPrice`);
    expect(s).toMatchObject({ status: 'DRAFT', seatPrice: '1200.00', actions: ['PUBLISH', 'CANCEL'] });
    expect((await gql(SEED.customer, `query { bookableSessions(orqspaceId: "${SEED.orqspace}") { id } }`)).bookableSessions).toHaveLength(0);
    await sess('publishServiceSession', { sessionId: s.id });
    const seat = await act(SEED.customer, 'bookSessionSeat', 'BookSessionInput', { idempotencyKey: 'bkg-seat-0001', sessionId: s.id, guests: 2, paymentMethod: 'ONLINE' });
    expect(seat).toMatchObject({ status: 'CONFIRMED', mode: 'SESSION', totalAmount: '2400.00' });
    expect(await gqlError(SEED.customer, `mutation($i: BookSessionInput!) { bookSessionSeat(input: $i) { id } }`, { i: { idempotencyKey: 'bkg-seat-0002', sessionId: s.id, guests: 2, paymentMethod: 'COD' } })).toMatch(/Not enough seats/);
    expect(await sess('startSessionPreparation', { sessionId: s.id })).toMatchObject({ status: 'PREPARING', booked: 2, available: 1 });
    expect((await sess('sendSessionReminders', { sessionId: s.id })).remindersSentAt).not.toBeNull();
    expect(await types(SEED.customer)).toContain('SESSION_UPDATE');
    await sess('startServiceSession', { sessionId: s.id });
    expect((await mine(seat.id)).status).toBe('IN_PROGRESS');
    await sess('completeServiceSession', { sessionId: s.id });
    expect((await mine(seat.id)).status).toBe('COMPLETED');
  });

  it('online: the meeting link is mandatory an hour before; it is sent with the reminders', async () => {
    const s = await act(SEED.owner, 'createServiceSession', 'CreateServiceSessionInput', { listingId: SEED.listingYoga, startsAt: at(5).toISOString(), endsAt: at(6).toISOString(), capacity: 20 }, S);
    expect(s.meetingLinkMissing).toBe(true);
    await sess('publishServiceSession', { sessionId: s.id });
    const seat = await act(SEED.customer, 'bookSessionSeat', 'BookSessionInput', { idempotencyKey: 'bkg-yoga-0001', sessionId: s.id, guests: 1, paymentMethod: 'COD' });
    expect(await gqlError(SEED.owner, `mutation($i: SessionActionInput!) { startServiceSession(input: $i) { id } }`, { i: { sessionId: s.id } })).toMatch(/Add the meeting link/);

    // One hour before: no link yet → the workspace is alerted (once).
    await sqlQuery(`update service_sessions set starts_at = now() + interval '50 minutes', ends_at = now() + interval '110 minutes' where id = $1`, [s.id]);
    await sqlQuery(`delete from delivery_notifications where type = 'SESSION_UPDATE'`);
    expect(await appGet(BookingJobs).sessionLeadWork()).toBe(1);
    expect(await types(SEED.owner)).toContain('SESSION_UPDATE');
    expect(await appGet(BookingJobs).sessionLeadWork()).toBe(0);

    await sess('setSessionMeetingLink', { sessionId: s.id, meetingLink: 'https://meet.example.com/yoga-123', send: false }, 'SessionMeetingLinkInput');
    expect((await mine(seat.id)).meetingLink).toBeNull(); // not sent yet
    expect(await appGet(BookingJobs).sessionLeadWork()).toBe(1); // now sent with the reminders
    expect((await mine(seat.id)).meetingLink).toBe('https://meet.example.com/yoga-123');
    expect(await types(SEED.customer)).toContain('SESSION_UPDATE');
    expect((await sess('startServiceSession', { sessionId: s.id })).status).toBe('LIVE');
    await sess('completeServiceSession', { sessionId: s.id });
  });

  it('cancelling a session cancels its participants with the reason', async () => {
    const s = await act(SEED.owner, 'createServiceSession', 'CreateServiceSessionInput', { listingId: SEED.listingWorkshop, startsAt: at(100).toISOString(), endsAt: at(102).toISOString(), capacity: 5 }, S);
    await sess('publishServiceSession', { sessionId: s.id });
    const seat = await act(SEED.customer, 'bookSessionSeat', 'BookSessionInput', { idempotencyKey: 'bkg-seat-cancel', sessionId: s.id, guests: 1, paymentMethod: 'COD' });
    await act(SEED.owner, 'cancelServiceSession', 'SessionReasonInput', { sessionId: s.id, reason: 'Instructor unwell' }, 'status');
    expect(await mine(seat.id)).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Instructor unwell' });
  });
});
