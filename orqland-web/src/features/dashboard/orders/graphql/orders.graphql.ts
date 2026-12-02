import { gql } from 'graphql-request';

const ADDRESS = `recipientName recipientPhone doorNo street landmark city state pincode latitude longitude`;
const AGENT = `userId orqUserId displayName avatar phone availability vehicleNumberMasked lastLat lastLng lastLocationAt`;
const DELIVERY = `
  id taskNumber status mode needsAttention attentionReason codAmount requiresOtp selfStaffName selfStaffPhone
  estimatedDistanceKm estimatedDurationMinutes pickupLat pickupLng dropoffLat dropoffLng acceptedAt pickedUpAt createdAt recalledAt recallReason returnedAt standby attemptNo
  agent { ${AGENT} }
  currentOffer { id agentUserId agentName expiresAt }
`;

/** One selection for cards and the order view, so a mutation result can replace the cached order. */
export const ORDER_FIELDS = `
  id orderNumber orderStatus paymentMethod paymentStatus requestedFulfilment fulfilmentMethod
  subtotalBase totalGst deliveryFee discountTotal totalAmount itemCount allowedNextStatuses
  customerNote rejectionReason cancellationReason
  createdAt acceptedAt preparingAt readyAt dispatchedAt deliveredAt completedAt cancelledAt
  scheduledFor preparationMinutes preparationDueAt
  deliveryType timezone scheduleConfirmedAt scheduleWindowOpensAt scheduleWindowOpenedAt expectedCompletionAt remainingMinutes delayMinutes isDelayed
  suggestedPreparationMinutes agentAssignedAt customerArrivedAt pickupVerifiedAt pickupVerificationMethod deliveryRecalledAt recallReason returnedToWorkspaceAt
  fulfilmentEstimate { preparationMinutes assignmentMinutes handoverMinutes travelMinutes distanceKm routeSource totalMinutes }
  cancelRequestStatus cancelRequestedAt cancelRequestReason cancelRequestResolution
  returnPickupDate returnWindowEndsAt distanceFromPickupKm amountPaid
  buyerSnapshot { name phone email orqUserId }
  deliveryAddressSnapshot { ${ADDRESS} }
  items { id title variantLabel sku imageUrl quantity unitBasePrice gstPercentage unitTotalPrice lineTotal stockRemaining }
  invoice { id mimeType sizeBytes originalName createdAt }
  history { id fromStatus toStatus actorRole actorName reason createdAt }
  delivery { ${DELIVERY} }
`;

const ORDER_DETAIL_FIELDS = `${ORDER_FIELDS} checkoutId payments { id kind method status amount provider providerReference occurredAt } stages { key label description at state }`;

export const ORQSPACE_ORDERS_QUERY = gql`
  query OrqspaceOrders($filter: OrqspaceOrdersFilterInput!) {
    orqspaceOrders(filter: $filter) { total page pageSize items { ${ORDER_FIELDS} } }
  }
`;

export const ORQSPACE_ORDER_SUMMARY_QUERY = gql`
  query OrqspaceOrderSummary($orqspaceId: ID!) {
    orqspaceOrderSummary(orqspaceId: $orqspaceId) {
      totalSales totalSalesChangePercent ongoingOrders newOrdersToday completedOrders completedChangePercent delayedOrders timezone
      tabs { queue count }
    }
  }
`;

export const ORQSPACE_ORDER_COUNTS_QUERY = gql`
  query OrqspaceOrderCounts($orqspaceId: ID!) {
    orqspaceOrderCounts(orqspaceId: $orqspaceId) { status count }
  }
`;

export const ORQSPACE_ORDER_QUERY = gql`
  query OrqspaceOrder($orderId: ID!) {
    orqspaceOrder(orderId: $orderId) { ${ORDER_DETAIL_FIELDS} }
  }
`;

export const ATTACH_ORDER_INVOICE = gql`
  mutation AttachOrderInvoice($orderId: ID!, $fileId: ID!) { attachOrderInvoice(orderId: $orderId, fileId: $fileId) { id } }
`;

const actionMutation = (name: string, inputType: string) => gql`
  mutation ${name.charAt(0).toUpperCase() + name.slice(1)}($input: ${inputType}!) {
    ${name}(input: $input) { ${ORDER_DETAIL_FIELDS} }
  }
`;

export const ORDER_ACTION_MUTATIONS = {
  acceptOrder: actionMutation('acceptOrder', 'AcceptOrderInput'),
  startPreparingOrder: actionMutation('startPreparingOrder', 'StartPreparationInput'),
  extendOrderPreparation: actionMutation('extendOrderPreparation', 'ExtendPreparationInput'),
  markOrderReady: actionMutation('markOrderReady', 'OrderActionInput'),
  markOrderAwaitingPickup: actionMutation('markOrderAwaitingPickup', 'OrderActionInput'),
  confirmCustomerPickup: actionMutation('confirmCustomerPickup', 'ConfirmCustomerPickupInput'),
  reopenOrderForFulfilment: actionMutation('reopenOrderForFulfilment', 'OrderActionInput'),
  rejectOrder: actionMutation('rejectOrder', 'OrderReasonInput'),
  cancelOrderByWorkspace: actionMutation('cancelOrderByWorkspace', 'OrderReasonInput'),
  approveOrderCancellation: actionMutation('approveOrderCancellation', 'OrderActionInput'),
  declineOrderCancellation: actionMutation('declineOrderCancellation', 'OrderReasonInput'),
  declineOrderReturn: actionMutation('declineOrderReturn', 'OrderReasonInput'),
  scheduleOrderReturnPickup: actionMutation('scheduleOrderReturnPickup', 'ScheduleReturnPickupInput'),
  markOrderReturned: actionMutation('markOrderReturned', 'MarkOrderReturnedInput'),
  approveOrderRefund: actionMutation('approveOrderRefund', 'ApproveRefundInput'),
  recordOrderPayment: actionMutation('recordOrderPayment', 'RecordOrderPaymentInput'),
} as const;

export type OrderActionName = keyof typeof ORDER_ACTION_MUTATIONS;

export const PREPARATION_TIMES_QUERY = gql`
  query OrqspacePreparationTimes($orqspaceId: ID!) { orqspacePreparationTimes(orqspaceId: $orqspaceId) { listingId title imageUrl preparationMinutes effectiveMinutes } }
`;
export const SET_PREPARATION_TIME = gql`
  mutation SetProductPreparationTime($input: SetPreparationTimeInput!) { setProductPreparationTime(input: $input) { listingId title imageUrl preparationMinutes effectiveMinutes } }
`;
const ADMIN = `userId orqUserId displayName phone role addedAt`;
export const WORKSPACE_ADMINS_QUERY = gql`query WorkspaceAdmins($orqspaceId: ID!) { workspaceAdmins(orqspaceId: $orqspaceId) { ${ADMIN} } }`;
export const ADD_WORKSPACE_ADMIN = gql`mutation AddWorkspaceAdmin($input: WorkspaceAdminInput!) { addWorkspaceAdmin(input: $input) { ${ADMIN} } }`;
export const REMOVE_WORKSPACE_ADMIN = gql`mutation RemoveWorkspaceAdmin($input: RemoveWorkspaceAdminInput!) { removeWorkspaceAdmin(input: $input) { ${ADMIN} } }`;
