/**
 * Order lifecycle & delivery rules end-to-end spec (product feedback, Nov 2026 + "Order lifecycle" PDF):
 * scheduled orders (Upcoming → New / Processing one hour before), per-product preparation times and the total
 * fulfilment time, "Delayed by X minutes", pickup arrival + OTP verification with the lifecycle stages, agents at
 * capacity, cancellation rules (agents never cancel after accepting; a live order is recalled, returned, then
 * reassigned or cancelled with a reason the customer sees), own-staff "Order Completed", GPS required to go online,
 * delegated workspace admins and the Socket.IO realtime channel.
 */
import { io, type Socket } from 'socket.io-client';
import { OrderScheduleJob } from '../orders/jobs/order-schedule.job';
import { DeliveryJobs } from './services/tasks/delivery-jobs';
import {
  appGet,
  appUrl,
  collectWithCode,
  gql,
  gqlError,
  goOnline,
  licenceImages,
  PLACE_ORDER,
  SEED,
  sqlQuery,
  startE2eApp,
  stopE2eApp,
  variantStock,
} from '../orders/testing/e2e-harness';

const PICKUP = { lat: 13.0827, lng: 80.2707 };
const AT_PICKUP = { lat: 13.0828, lng: 80.2708, accuracyM: 12 };
const REGISTER = `mutation($input: RegisterDeliveryAgentInput!) { registerAsDeliveryAgent(input: $input) { agentStatus } }`;
const ORDER_FIELDS = `id orderNumber orderStatus deliveryType fulfilmentMethod scheduledFor scheduleConfirmedAt scheduleWindowOpensAt scheduleWindowOpenedAt preparationMinutes
  suggestedPreparationMinutes expectedCompletionAt remainingMinutes delayMinutes isDelayed customerArrivedAt returnedToWorkspaceAt deliveryRecalledAt recallReason cancellationReason
  fulfilmentEstimate { preparationMinutes assignmentMinutes handoverMinutes travelMinutes distanceKm routeSource totalMinutes }
  delivery { id status mode attemptNo }`;
const order = async (id: string, user = SEED.owner) => (await gql(user, `query($id: ID!) { orqspaceOrder(orderId: $id) { ${ORDER_FIELDS} } }`, { id })).orqspaceOrder;
const queueIds = async (queue: string) =>
  (await gql(SEED.owner, `query($f: OrqspaceOrdersFilterInput!) { orqspaceOrders(filter: $f) { items { id } } }`, { f: { orqspaceId: SEED.orqspace, queue, pageSize: 50 } })).orqspaceOrders.items.map(
    (o: { id: string }) => o.id,
  );
const act = (user: string, name: string, type: string, input: Record<string, unknown>, fields = 'orderStatus') => gql(user, `mutation($i: ${type}!) { ${name}(input: $i) { ${fields} } }`, { i: input });
const notificationTypes = async (userId: string) => (await sqlQuery<{ type: string }>('select type from delivery_notifications where user_id = $1', [userId])).map((r) => r.type);

async function place(key: string, extra: Record<string, unknown> = {}, listingId = SEED.listingSimple) {
  const body = await gql(SEED.customer, PLACE_ORDER, {
    input: { idempotencyKey: key, items: [{ listingId, quantity: 1 }], paymentMethod: 'COD', requestedFulfilment: 'DELIVERY', addressId: SEED.address, ...extra },
  });
  return body.placeOrder.orders[0] as { id: string; orderNumber: string };
}

/** Accept → start preparation → agent Ravi accepts → mark ready → picked up at the pickup point. */
async function outForDelivery(key: string) {
  const o = await place(key);
  await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id, startPreparation: true });
  const d = await act(SEED.owner, 'dispatchOrder', 'DispatchOrderInput', { orderId: o.id, mode: 'AGENT', assignmentType: 'MANUAL', agentUserId: SEED.agentRavi }, 'id currentOffer { id }');
  await act(SEED.agentRavi, 'acceptDeliveryOffer', 'OfferResponseInput', { offerId: d.dispatchOrder.currentOffer.id }, 'status');
  await act(SEED.owner, 'markOrderReady', 'OrderActionInput', { orderId: o.id });
  await act(SEED.agentRavi, 'confirmDeliveryPickup', 'TaskActionInput', { taskId: d.dispatchOrder.id, ...AT_PICKUP }, 'status');
  return { ...o, taskId: d.dispatchOrder.id as string };
}

beforeAll(async () => {
  await startE2eApp();
  await gql(SEED.agentRavi, REGISTER, {
    input: { ...(await licenceImages(SEED.agentRavi)), licenceNumber: 'TN09 2015 0001234', dateOfBirth: '1995-04-12', vehicleNumber: 'TN09AB1234', vehicleCategory: 'MOTORCYCLE', consent: true },
  });
  await act(SEED.owner, 'updateOrqspaceDeliverySettings', 'UpdateDeliverySettingsInput', {
    orqspaceId: SEED.orqspace,
    pickupLat: PICKUP.lat,
    pickupLng: PICKUP.lng,
    pickupAddress: { street: 'Anna Salai', city: 'Chennai', pincode: '600002' },
  }, 'readyForAgentDispatch');
  const invite = await act(SEED.owner, 'inviteDeliveryAgent', 'InviteDeliveryAgentInput', { orqspaceId: SEED.orqspace, orqUserId: 'ORQRAVI00003', ratePerKm: '12' }, 'id');
  await act(SEED.agentRavi, 'respondToDeliveryInvitation', 'RespondToInvitationInput', { connectionId: invite.inviteDeliveryAgent.id, accept: true }, 'status');
  await goOnline(SEED.agentRavi, PICKUP.lat, PICKUP.lng);
});
afterAll(stopE2eApp);

describe('Delegated workspace admins (assertWorkspaceAccess)', () => {
  it('only the owner adds admins by Orq ID; an admin manages orders but cannot change admins', async () => {
    expect(await gqlError(SEED.agentPriya, `query { orqspaceOrders(filter: { orqspaceId: "${SEED.orqspace}" }) { total } }`)).toMatch(/do not manage/);
    const added = await act(SEED.owner, 'addWorkspaceAdmin', 'WorkspaceAdminInput', { orqspaceId: SEED.orqspace, orqUserId: 'orqpriya0004' }, 'role orqUserId');
    expect(added.addWorkspaceAdmin).toEqual([
      { role: 'OWNER', orqUserId: 'ORQSHAJU0001' },
      { role: 'ADMIN', orqUserId: 'ORQPRIYA0004' },
    ]);
    expect((await gql(SEED.agentPriya, `query { orqspaceOrders(filter: { orqspaceId: "${SEED.orqspace}" }) { total } }`)).orqspaceOrders.total).toBeGreaterThanOrEqual(0);
    expect(await gqlError(SEED.agentPriya, `mutation($i: WorkspaceAdminInput!) { addWorkspaceAdmin(input: $i) { role } }`, { i: { orqspaceId: SEED.orqspace, orqUserId: 'ORQMARIA0002' } })).toMatch(
      /Only the workspace owner/,
    );
    expect(await gqlError(SEED.owner, `mutation($i: WorkspaceAdminInput!) { addWorkspaceAdmin(input: $i) { role } }`, { i: { orqspaceId: SEED.orqspace, orqUserId: 'ORQPRIYA0004' } })).toMatch(/already an administrator/);
  });
});

describe('Scheduled orders: Upcoming until one hour before, then New / Processing', () => {
  it('keeps a scheduled order in Upcoming, confirms the schedule on accept, and moves it at T−60 min', async () => {
    const at = new Date(Date.now() + 3 * 3_600_000);
    const o = await place('lc-sched-1', { scheduledFor: at.toISOString() });
    let detail = await order(o.id);
    expect(detail.deliveryType).toBe('SCHEDULED_DELIVERY');
    expect(new Date(detail.scheduleWindowOpensAt).getTime()).toBe(at.getTime() - 3_600_000);
    expect(await queueIds('UPCOMING')).toContain(o.id);
    expect(await queueIds('NEW')).not.toContain(o.id);

    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id });
    detail = await order(o.id);
    expect(detail.scheduleConfirmedAt).not.toBeNull();
    expect(await queueIds('UPCOMING')).toContain(o.id);
    expect(await queueIds('PROCESSING')).not.toContain(o.id);

    // 50 minutes before the scheduled time it is due: Processing, waiting for Start Preparation.
    await sqlQuery(`update orders set scheduled_for = now() + interval '50 minutes' where id = $1`, [o.id]);
    expect(await queueIds('PROCESSING')).toContain(o.id);
    expect(await queueIds('UPCOMING')).not.toContain(o.id);
    expect(await appGet(OrderScheduleJob).run()).toBeGreaterThanOrEqual(1);
    expect((await order(o.id)).scheduleWindowOpenedAt).not.toBeNull();
    expect(await notificationTypes(SEED.owner)).toContain('ORDER_SCHEDULE_DUE');
    expect(await notificationTypes(SEED.agentPriya)).toContain('ORDER_SCHEDULE_DUE'); // delegated admin too
    expect(await appGet(OrderScheduleJob).run()).toBe(0); // recorded once

    // A scheduled order that has not been accepted yet moves to New instead.
    const later = await place('lc-sched-2', { scheduledFor: new Date(Date.now() + 2 * 3_600_000).toISOString(), requestedFulfilment: 'PICKUP', addressId: undefined });
    expect((await order(later.id)).deliveryType).toBe('SCHEDULED_PICKUP');
    await sqlQuery(`update orders set scheduled_for = now() + interval '40 minutes' where id = $1`, [later.id]);
    expect(await queueIds('NEW')).toContain(later.id);
  });
});

describe('Preparation time, total fulfilment time and delay', () => {
  it('suggests the per-product preparation time and promises preparation + assignment + handover + travel', async () => {
    const times = await act(SEED.owner, 'setProductPreparationTime', 'SetPreparationTimeInput', { orqspaceId: SEED.orqspace, listingId: SEED.listingSimple, preparationMinutes: 25 }, 'listingId preparationMinutes effectiveMinutes');
    expect(times.setProductPreparationTime.find((t: { listingId: string }) => t.listingId === SEED.listingSimple)).toEqual({ listingId: SEED.listingSimple, preparationMinutes: 25, effectiveMinutes: 25 });
    expect(await gqlError(SEED.customer, `query { orqspacePreparationTimes(orqspaceId: "${SEED.orqspace}") { listingId } }`)).toMatch(/do not manage/);

    const o = await place('lc-prep-1');
    expect((await order(o.id)).suggestedPreparationMinutes).toBe(25);
    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id });
    expect((await order(o.id)).expectedCompletionAt).toBeNull(); // time is only set at Start Preparation
    await act(SEED.owner, 'startPreparingOrder', 'StartPreparationInput', { orderId: o.id });
    const d = await order(o.id);
    expect(d.preparationMinutes).toBe(25);
    const e = d.fulfilmentEstimate;
    expect(e).toMatchObject({ preparationMinutes: 25, assignmentMinutes: 5, handoverMinutes: 5, routeSource: 'ESTIMATE' });
    expect(e.travelMinutes).toBeGreaterThan(10); // ~7.7 km by road at city speed
    expect(e.totalMinutes).toBe(25 + 5 + 5 + e.travelMinutes);
    expect(Math.abs(new Date(d.expectedCompletionAt).getTime() - (Date.now() + e.totalMinutes * 60_000))).toBeLessThan(10_000);
    expect(d.remainingMinutes).toBeGreaterThanOrEqual(e.totalMinutes - 1);
    expect(d).toMatchObject({ isDelayed: false, delayMinutes: 0 });

    // Past the promise: "Delayed by X minutes", the Delayed tab and the summary count.
    await sqlQuery(`update orders set expected_completion_at = now() - interval '12 minutes 10 seconds' where id = $1`, [o.id]);
    expect(await order(o.id)).toMatchObject({ isDelayed: true, delayMinutes: 12, remainingMinutes: null });
    expect(await queueIds('DELAYED')).toContain(o.id);
    const summary = (await gql(SEED.owner, `query { orqspaceOrderSummary(orqspaceId: "${SEED.orqspace}") { delayedOrders timezone } }`)).orqspaceOrderSummary;
    expect(summary.delayedOrders).toBeGreaterThanOrEqual(1);
    expect(summary.timezone).toBe('Asia/Kolkata');
  });

  it('excludes delivery time for pickup orders', async () => {
    const o = await place('lc-prep-pickup', { requestedFulfilment: 'PICKUP', addressId: undefined });
    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id, startPreparation: true, preparationMinutes: 10 });
    expect((await order(o.id)).fulfilmentEstimate).toEqual({ preparationMinutes: 10, assignmentMinutes: 0, handoverMinutes: 0, travelMinutes: 0, distanceKm: null, routeSource: 'NONE', totalMinutes: 10 });
  });
});

describe('Customer pickup: ready for collection → arrival → verification → completed', () => {
  it('records the arrival, verifies with the pickup code and fills every lifecycle stage', async () => {
    const o = await place('lc-pickup-1', { requestedFulfilment: 'PICKUP', addressId: undefined });
    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id, startPreparation: true });
    await act(SEED.owner, 'markOrderReady', 'OrderActionInput', { orderId: o.id });
    await act(SEED.owner, 'markOrderAwaitingPickup', 'OrderActionInput', { orderId: o.id });
    const arrived = await act(SEED.customer, 'markArrivedForPickup', 'OrderActionInput', { orderId: o.id, note: 'Parked outside' }, 'customerArrivedAt pickupCode');
    expect(arrived.markArrivedForPickup.customerArrivedAt).not.toBeNull();
    expect(arrived.markArrivedForPickup.pickupCode).toMatch(/^\d{4}$/);
    expect(await notificationTypes(SEED.owner)).toContain('ORDER_CUSTOMER_ARRIVED');
    expect((await gql(SEED.owner, `query($id: ID!) { orqspaceOrder(orderId: $id) { pickupCode } }`, { id: o.id })).orqspaceOrder.pickupCode).toBeNull(); // customer-only

    await collectWithCode(o.id, SEED.customer, SEED.owner);
    const stages = (await gql(SEED.customer, `query($id: ID!) { myOrder(orderId: $id) { stages { key state at } } }`, { id: o.id })).myOrder.stages;
    expect(stages.map((s: { key: string }) => s.key)).toEqual([
      'ORDER_RECEIVED',
      'ORDER_ACCEPTED',
      'PREPARATION_STARTED',
      'PREPARATION_COMPLETED',
      'READY_FOR_COLLECTION',
      'CUSTOMER_ARRIVED',
      'PICKUP_VERIFIED',
      'PICKUP_CONFIRMED',
      'ORDER_COMPLETED',
    ]);
    expect(stages.every((s: { state: string; at: string | null }) => s.state === 'DONE' && s.at)).toBe(true);
  });
});

describe('Cancellation rules and the live-order recall', () => {
  let live: { id: string; taskId: string };

  it('shows an agent on a delivery as busy; a request still reaches them and waits on standby when the route differs', async () => {
    live = await outForDelivery('lc-recall-1');
    const agents = (await gql(SEED.owner, `query { orqspaceDeliveryAgents(filter: { orqspaceId: "${SEED.orqspace}" }) { agent { atCapacity activeTaskCount maxConcurrentTasks onDelivery availability } } }`)).orqspaceDeliveryAgents;
    expect(agents[0].agent).toEqual({ atCapacity: true, activeTaskCount: 1, maxConcurrentTasks: 1, onDelivery: true, availability: 'BUSY' });
    const other = await place('lc-capacity');
    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: other.id, startPreparation: true });
    const sent = await act(SEED.owner, 'dispatchOrder', 'DispatchOrderInput', { orderId: other.id, mode: 'AGENT', assignmentType: 'MANUAL', agentUserId: SEED.agentRavi }, 'id status currentOffer { id }');
    expect(sent.dispatchOrder.status).toBe('OFFERED');
    // A drop far from the current route: once accepted it waits until the current delivery ends.
    await sqlQuery(`update delivery_tasks set dropoff_lat = 13.3500, dropoff_lng = 80.0500 where id = $1`, [sent.dispatchOrder.id]);
    const accepted = await act(SEED.agentRavi, 'acceptDeliveryOffer', 'OfferResponseInput', { offerId: sent.dispatchOrder.currentOffer.id }, 'status standby');
    expect(accepted.acceptDeliveryOffer).toEqual({ status: 'ACCEPTED', standby: true });
    expect(await gqlError(SEED.agentRavi, `mutation($i: TaskActionInput!) { markArrivingAtPickup(input: $i) { status } }`, { i: { taskId: sent.dispatchOrder.id } })).toMatch(/on standby/);
    expect(await notificationTypes(SEED.owner)).toContain('DELIVERY_STATUS_CHANGED');
    // Tidy up so the agent has only the live delivery for the recall tests below.
    await act(SEED.owner, 'cancelDeliveryTask', 'TaskReasonInput', { taskId: sent.dispatchOrder.id, reason: 'Sending it another way' }, 'status');
  });

  it('agents cannot cancel after accepting; the workspace cannot cancel a live order outright', async () => {
    expect(await gqlError(SEED.agentRavi, `mutation($i: TaskReasonInput!) { cancelDeliveryTask(input: $i) { status } }`, { i: { taskId: live.taskId, reason: 'Not going' } })).toMatch(/do not manage/);
    expect(await gqlError(SEED.agentRavi, `mutation($i: TaskReasonInput!) { recallDelivery(input: $i) { status } }`, { i: { taskId: live.taskId, reason: 'x' } })).toMatch(/do not manage/);
    expect(await gqlError(SEED.owner, `mutation($i: OrderReasonInput!) { cancelOrderByWorkspace(input: $i) { orderStatus } }`, { i: { orderId: live.id, reason: 'Out of stock' } })).toMatch(/Recall the delivery first/);
  });

  it('recall → the agent returns the goods at the pickup point → cancel fully with a reason the customer sees', async () => {
    const stock = await variantStock(SEED.variantSimpleDefault);
    const recalled = await act(SEED.owner, 'recallDelivery', 'TaskReasonInput', { taskId: live.taskId, reason: 'Customer called to cancel' }, 'status recallReason');
    expect(recalled.recallDelivery).toEqual({ status: 'RECALLED', recallReason: 'Customer called to cancel' });
    expect(await order(live.id)).toMatchObject({ orderStatus: 'DELIVERY_RECALLED', recallReason: 'Customer called to cancel', returnedToWorkspaceAt: null });
    expect(await notificationTypes(SEED.agentRavi)).toContain('DELIVERY_RECALLED');

    // Reassigning or cancelling waits for the goods.
    expect(await gqlError(SEED.owner, `mutation($i: OrderReasonInput!) { cancelOrderByWorkspace(input: $i) { orderStatus } }`, { i: { orderId: live.id, reason: 'x' } })).toMatch(/bringing the order back/);
    expect(await gqlError(SEED.owner, `mutation($i: OrderActionInput!) { reopenOrderForFulfilment(input: $i) { orderStatus } }`, { i: { orderId: live.id } })).toMatch(/bringing the order back/);
    expect(await gqlError(SEED.agentRavi, `mutation($i: TaskActionInput!) { returnDeliveryToOrigin(input: $i) { status } }`, { i: { taskId: live.taskId, lat: 13.0866, lng: 80.2707, accuracyM: 10 } })).toMatch(
      /from the pickup point/,
    );
    await act(SEED.agentRavi, 'returnDeliveryToOrigin', 'TaskActionInput', { taskId: live.taskId, ...AT_PICKUP }, 'status');
    expect((await order(live.id)).returnedToWorkspaceAt).not.toBeNull();
    expect(await notificationTypes(SEED.owner)).toContain('DELIVERY_STATUS_CHANGED');

    const cancelled = await act(SEED.owner, 'cancelOrderByWorkspace', 'OrderReasonInput', { orderId: live.id, reason: 'Sorry — the customer asked us to cancel; refund on its way' });
    expect(cancelled.cancelOrderByWorkspace.orderStatus).toBe('CANCELLED');
    const mine = (await gql(SEED.customer, `query($id: ID!) { myOrder(orderId: $id) { orderStatus cancellationReason } }`, { id: live.id })).myOrder;
    expect(mine).toEqual({ orderStatus: 'CANCELLED', cancellationReason: 'Sorry — the customer asked us to cancel; refund on its way' });
    expect(await notificationTypes(SEED.customer)).toContain('ORDER_CANCELLED');
    expect(await variantStock(SEED.variantSimpleDefault)).toBe(stock + 1);
    const [cod] = await sqlQuery<{ status: string }>('select status from delivery_cod_records where task_id = $1', [live.taskId]);
    expect(cod.status).toBe('NOT_COLLECTED');
    const ravi = (await gql(SEED.agentRavi, `query { runHome { profile { availability } } }`)).runHome.profile;
    expect(ravi.availability).toBe('ONLINE');
  });

  it('or: the workspace confirms the return and reassigns to own staff, completed with "Order Completed"', async () => {
    const o = await outForDelivery('lc-recall-2');
    await act(SEED.owner, 'recallDelivery', 'TaskReasonInput', { taskId: o.taskId, reason: 'Wrong item packed' }, 'status');
    await act(SEED.owner, 'confirmDeliveryReturned', 'TaskActionInput', { taskId: o.taskId }, 'status');
    expect((await act(SEED.owner, 'reopenOrderForFulfilment', 'OrderActionInput', { orderId: o.id }, 'orderStatus fulfilmentMethod')).reopenOrderForFulfilment).toEqual({
      orderStatus: 'READY_FOR_FULFILMENT',
      fulfilmentMethod: null,
    });
    const self = await act(SEED.owner, 'dispatchOrder', 'DispatchOrderInput', { orderId: o.id, mode: 'SELF', selfStaffName: 'Arun', selfStaffPhone: '+919800000099' }, 'id attemptNo selfStaffPhone');
    expect(self.dispatchOrder).toMatchObject({ attemptNo: 2, selfStaffPhone: '+919800000099' });
    const otp = (await gql(SEED.customer, `query($id: ID!) { myOrder(orderId: $id) { deliveryOtp } }`, { id: o.id })).myOrder.deliveryOtp;
    // "Order Completed" straight from the assigned card (no separate "out for delivery" step).
    await act(SEED.owner, 'updateSelfDelivery', 'SelfDeliveryUpdateInput', { taskId: self.dispatchOrder.id, step: 'DELIVERED', otp, codCollectedAmount: '504.00', codMethod: 'CASH' }, 'status');
    expect((await order(o.id)).orderStatus).toBe('DELIVERED');
    const stages = (await gql(SEED.owner, `query($id: ID!) { orqspaceOrder(orderId: $id) { stages { key state } } }`, { id: o.id })).orqspaceOrder.stages;
    expect(stages.find((s: { key: string }) => s.key === 'AGENT_ASSIGNED').state).toBe('DONE');
    expect(stages.find((s: { key: string }) => s.key === 'ORDER_COMPLETED').state).toBe('DONE');
  });
});

describe('Location enforcement for agents', () => {
  it('sets an ONLINE agent offline when their location stops updating', async () => {
    await sqlQuery(`update delivery_agent_profiles set last_location_at = now() - interval '30 minutes' where user_id = $1`, [SEED.agentRavi]);
    expect(await appGet(DeliveryJobs).offlineWithoutLocation()).toBe(1);
    expect((await gql(SEED.agentRavi, `query { runHome { profile { availability } } }`)).runHome.profile.availability).toBe('OFFLINE');
    expect(await notificationTypes(SEED.agentRavi)).toContain('AGENT_SET_OFFLINE');
    await goOnline(SEED.agentRavi, PICKUP.lat, PICKUP.lng);
  });
});

describe('Realtime (Socket.IO /realtime)', () => {
  const sockets: Socket[] = [];
  const connect = (userId: string | null) =>
    new Promise<Socket>((resolve, reject) => {
      const s = io(`${appUrl()}/realtime`, { auth: userId ? { token: `dev:${userId}` } : {}, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', (e) => reject(e));
    });
  const next = <T>(s: Socket, event: string, match: (p: T) => boolean = () => true) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${event} within 5 s`)), 5_000);
      const handler = (p: T) => {
        if (!match(p)) return;
        clearTimeout(timer);
        s.off(event, handler);
        resolve(p);
      };
      s.on(event, handler);
    });
  const subscribe = (s: Socket, kind: string, id: string) => s.emitWithAck('subscribe', { kind, id });
  afterAll(() => sockets.forEach((s) => s.disconnect()));

  it('refuses unauthenticated sockets and rooms the user may not see', async () => {
    await expect(connect(null)).rejects.toThrow(/UNAUTHENTICATED/);
    const customer = await connect(SEED.customer);
    expect(await subscribe(customer, 'orqspace', SEED.orqspace)).toEqual({ ok: false, error: 'FORBIDDEN' });
  });

  it('pushes order updates to the workspace and the customer instead of polling', async () => {
    const owner = await connect(SEED.owner);
    const customer = await connect(SEED.customer);
    expect(await subscribe(owner, 'orqspace', SEED.orqspace)).toMatchObject({ ok: true });
    const o = await place('lc-realtime-1');
    expect(await subscribe(customer, 'order', o.id)).toMatchObject({ ok: true });
    const forOwner = next<{ orderId: string; status: string }>(owner, 'order.updated', (p) => p.orderId === o.id);
    const forCustomer = next<{ orderId: string; status: string }>(customer, 'order.updated', (p) => p.orderId === o.id);
    await act(SEED.owner, 'acceptOrder', 'AcceptOrderInput', { orderId: o.id });
    expect(await forOwner).toMatchObject({ orderId: o.id, status: 'ACCEPTED' });
    expect(await forCustomer).toMatchObject({ orderId: o.id, status: 'ACCEPTED' });
  });

  it('streams agent GPS from Run over the socket to the workspace live map', async () => {
    const owner = await connect(SEED.owner);
    await subscribe(owner, 'orqspace', SEED.orqspace);
    const agent = await connect(SEED.agentRavi);
    await sqlQuery(`update delivery_agent_profiles set last_location_at = now() - interval '1 minute' where user_id = $1`, [SEED.agentRavi]);
    const seen = next<{ agentUserId: string; lat: number; lng: number }>(owner, 'delivery.location', (p) => p.agentUserId === SEED.agentRavi);
    const ack = await agent.emitWithAck('location:update', { lat: 13.0831, lng: 80.2712, accuracyM: 8, recordedAt: new Date().toISOString() });
    expect(ack).toEqual({ accepted: true, trackingActive: true, reason: null });
    expect(await seen).toMatchObject({ agentUserId: SEED.agentRavi, lat: 13.0831, lng: 80.2712 });
    expect(await agent.emitWithAck('location:update', { lat: 'x' })).toMatchObject({ accepted: false, reason: 'Invalid location' });
  });
});

describe('Workspace admin removal', () => {
  it('revokes access when the owner removes an admin', async () => {
    await act(SEED.owner, 'removeWorkspaceAdmin', 'RemoveWorkspaceAdminInput', { orqspaceId: SEED.orqspace, userId: SEED.agentPriya }, 'role');
    expect(await gqlError(SEED.agentPriya, `query { orqspaceOrders(filter: { orqspaceId: "${SEED.orqspace}" }) { total } }`)).toMatch(/do not manage/);
  });
});
