import { gql } from 'graphql-request';

const ADDRESS = `recipientName recipientPhone doorNo street landmark city state pincode latitude longitude`;
export const BOOKING_FIELDS = `
  id bookingNumber orqspaceId orqspaceName listingId sessionId serviceType mode status statusTitle title imageUrl durationMinutes guests priceUnit unitPrice totalAmount
  paymentMethod paymentStatus distanceKm travelMinutes assignedStaffName assignedStaffPhone staffAssignedAt navigationUrl customerNote requestedStart requestedEnd scheduledStart scheduledEnd
  proposedStart proposedEnd proposedByRole proposalNote proposalStatus proposalCount startsAt endsAt customerArrivedAt serviceStartedAt completedAt
  rejectionReason cancellationReason cancelledByRole remainingMinutes progress delayMinutes supportWindowEndsAt nextStep nextStepLabel nextStepOpensAt actions meetingLink createdAt
  customerSnapshot { name phone email orqUserId }
  serviceAddress { ${ADDRESS} }
`;
const OFFERING = `listingId title imageUrl price serviceType durationMinutes allowSlotBooking allowRequests preparationMinutes maxGuests priceUnit serviceRadiusKm supportWindowHours isActive configured`;
const SLOT = `id listingId startsAt endsAt capacity booked available status`;
export const SESSION_FIELDS = `id sessionNumber listingId serviceType title startsAt endsAt capacity booked available seatPrice status meetingLink meetingLinkSentAt meetingLinkDueAt meetingLinkMissing remindersSentAt remainingMinutes actions venue { ${ADDRESS} }`;

export const ORQSPACE_BOOKINGS = gql`query OrqspaceBookings($filter: OrqspaceBookingsFilterInput!) { orqspaceBookings(filter: $filter) { total page pageSize items { ${BOOKING_FIELDS} } } }`;
export const ORQSPACE_BOOKING = gql`query OrqspaceBooking($bookingId: ID!) { orqspaceBooking(bookingId: $bookingId) { ${BOOKING_FIELDS} events { id toStatus actorRole reason createdAt } } }`;
export const BOOKING_SUMMARY = gql`query OrqspaceBookingSummary($orqspaceId: ID!) { orqspaceBookingSummary(orqspaceId: $orqspaceId) { totalSales ongoing completed requests today tabs { queue count } } }`;
export const SERVICE_OFFERINGS = gql`query OrqspaceServiceOfferings($orqspaceId: ID!) { orqspaceServiceOfferings(orqspaceId: $orqspaceId) { ${OFFERING} } }`;
export const CREATE_SERVICE = gql`mutation CreateService($input: CreateServiceInput!) { createService(input: $input) { ${OFFERING} } }`;
export const UPSERT_OFFERING = gql`mutation UpsertServiceOffering($input: UpsertServiceOfferingInput!) { upsertServiceOffering(input: $input) { ${OFFERING} } }`;
export const CREATE_SLOTS = gql`mutation CreateServiceSlots($input: CreateServiceSlotsInput!) { createServiceSlots(input: $input) { ${SLOT} } }`;
export const WORKSPACE_SLOTS = gql`query OrqspaceServiceSlots($listingId: ID!, $from: DateTime!, $to: DateTime!) { orqspaceServiceSlots(listingId: $listingId, from: $from, to: $to) { ${SLOT} } }`;
export const SESSIONS = gql`query OrqspaceServiceSessions($orqspaceId: ID!) { orqspaceServiceSessions(orqspaceId: $orqspaceId) { ${SESSION_FIELDS} } }`;
export const CREATE_SESSION = gql`mutation CreateServiceSession($input: CreateServiceSessionInput!) { createServiceSession(input: $input) { ${SESSION_FIELDS} } }`;

const bookingMutation = (name: string, type: string) => gql`mutation ${name[0].toUpperCase() + name.slice(1)}($input: ${type}!) { ${name}(input: $input) { ${BOOKING_FIELDS} } }`;
export const BOOKING_ACTIONS = {
  acceptBooking: bookingMutation('acceptBooking', 'BookingActionInput'),
  rejectBooking: bookingMutation('rejectBooking', 'BookingReasonInput'),
  proposeBookingTime: bookingMutation('proposeBookingTime', 'ProposeBookingTimeInput'),
  respondToCustomerProposal: bookingMutation('respondToCustomerProposal', 'RespondToProposalInput'),
  startBookingPreparation: bookingMutation('startBookingPreparation', 'StartBookingPreparationInput'),
  markBookingReady: bookingMutation('markBookingReady', 'BookingActionInput'),
  startBookingTravel: bookingMutation('startBookingTravel', 'BookingActionInput'),
  markArrivedAtCustomer: bookingMutation('markArrivedAtCustomer', 'BookingActionInput'),
  startBookingService: bookingMutation('startBookingService', 'BookingActionInput'),
  completeBookingService: bookingMutation('completeBookingService', 'CompleteBookingInput'),
  markBookingNoShow: bookingMutation('markBookingNoShow', 'BookingActionInput'),
  markBookingCustomerArrived: bookingMutation('markBookingCustomerArrived', 'BookingActionInput'),
  markBookingPaid: bookingMutation('markBookingPaid', 'BookingActionInput'),
  assignBookingStaff: bookingMutation('assignBookingStaff', 'AssignBookingStaffInput'),
  cancelBookingByWorkspace: bookingMutation('cancelBookingByWorkspace', 'BookingReasonInput'),
  // customer
  bookService: bookingMutation('bookService', 'BookServiceInput'),
  bookSessionSeat: bookingMutation('bookSessionSeat', 'BookSessionInput'),
  proposeMyBookingTime: bookingMutation('proposeMyBookingTime', 'ProposeBookingTimeInput'),
  respondToWorkspaceProposal: bookingMutation('respondToWorkspaceProposal', 'RespondToProposalInput'),
  cancelMyServiceBooking: bookingMutation('cancelMyServiceBooking', 'BookingReasonInput'),
  markArrivedForBooking: bookingMutation('markArrivedForBooking', 'BookingActionInput'),
} as const;
export type BookingActionName = keyof typeof BOOKING_ACTIONS;

const sessionMutation = (name: string, type: string) => gql`mutation ${name[0].toUpperCase() + name.slice(1)}($input: ${type}!) { ${name}(input: $input) { ${SESSION_FIELDS} } }`;
export const SESSION_ACTIONS = {
  publishServiceSession: sessionMutation('publishServiceSession', 'SessionActionInput'),
  startSessionPreparation: sessionMutation('startSessionPreparation', 'SessionActionInput'),
  sendSessionReminders: sessionMutation('sendSessionReminders', 'SessionActionInput'),
  setSessionMeetingLink: sessionMutation('setSessionMeetingLink', 'SessionMeetingLinkInput'),
  startServiceSession: sessionMutation('startServiceSession', 'SessionActionInput'),
  completeServiceSession: sessionMutation('completeServiceSession', 'SessionActionInput'),
  cancelServiceSession: sessionMutation('cancelServiceSession', 'SessionReasonInput'),
} as const;
export type SessionActionName = keyof typeof SESSION_ACTIONS;

// customer
export const BOOKABLE_SERVICES = gql`query BookableServices($orqspaceId: ID!) { bookableServices(orqspaceId: $orqspaceId) { ${OFFERING} } }`;
export const OPEN_SLOTS = gql`query ServiceSlots($listingId: ID!, $from: DateTime!, $to: DateTime!) { serviceSlots(listingId: $listingId, from: $from, to: $to, includeBooked: true) { ${SLOT} } }`;
/** Times already booked for a one-at-a-time service — shown as unavailable before the customer picks a time. */
export const BUSY_TIMES = gql`query ServiceBusyTimes($listingId: ID!, $from: DateTime!, $to: DateTime!) { serviceBusyTimes(listingId: $listingId, from: $from, to: $to) { start end } }`;
export const BOOKABLE_SESSIONS = gql`query BookableSessions($orqspaceId: ID!) { bookableSessions(orqspaceId: $orqspaceId) { ${SESSION_FIELDS} } }`;
export const MY_BOOKINGS = gql`query MyServiceBookings { myServiceBookings { total items { ${BOOKING_FIELDS} } } }`;
