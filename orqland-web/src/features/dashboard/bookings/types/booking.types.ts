import type { AddressSnapshot } from '../../orders/types/order.types';

export type ServiceType = 'AT_PROVIDER_LOCATION' | 'AT_CUSTOMER_LOCATION' | 'DINE_IN' | 'CONSULTING' | 'EVENT' | 'WORKSHOP' | 'ONLINE';
export type BookingStatus = 'PENDING' | 'TIME_PROPOSED' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'TRAVELLING' | 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'NO_SHOW' | 'EXPIRED';
export type BookingQueue = 'ALL' | 'REQUESTS' | 'UPCOMING' | 'TODAY' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';
export type SessionStatus = 'DRAFT' | 'PUBLISHED' | 'PREPARING' | 'LIVE' | 'COMPLETED' | 'CANCELLED';

export interface Booking {
  id: string;
  bookingNumber: string;
  orqspaceId: string;
  orqspaceName: string | null;
  listingId: string | null;
  sessionId: string | null;
  serviceType: ServiceType;
  mode: 'SLOT' | 'REQUEST' | 'SESSION';
  status: BookingStatus;
  statusTitle: string;
  title: string;
  imageUrl: string | null;
  durationMinutes: number;
  guests: number;
  priceUnit: 'PER_PERSON' | 'PER_BOOKING';
  unitPrice: string;
  totalAmount: string;
  paymentMethod: 'ONLINE' | 'COD';
  paymentStatus: 'PENDING' | 'PAID' | 'REFUND_DUE' | 'REFUNDED';
  customerSnapshot: { name: string; phone: string | null; email: string | null; orqUserId: string };
  serviceAddress: AddressSnapshot | null;
  distanceKm: string | null;
  travelMinutes: number | null;
  customerNote: string | null;
  requestedStart: string;
  requestedEnd: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  proposedStart: string | null;
  proposedEnd: string | null;
  proposedByRole: string | null;
  proposalNote: string | null;
  proposalStatus: string | null;
  proposalCount: number;
  startsAt: string;
  endsAt: string;
  customerArrivedAt: string | null;
  serviceStartedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  cancelledByRole: string | null;
  remainingMinutes: number | null;
  progress: number | null;
  delayMinutes: number;
  supportWindowEndsAt: string | null;
  nextStep: BookingStatus | null;
  nextStepLabel: string | null;
  actions: string[];
  meetingLink: string | null;
  createdAt: string;
  events?: { id: string; toStatus: BookingStatus; actorRole: string; reason: string | null; createdAt: string }[];
}

export interface BookingSummary {
  totalSales: string;
  ongoing: number;
  completed: number;
  requests: number;
  today: number;
  tabs: { queue: BookingQueue; count: number }[];
}

export interface ServiceOffering {
  listingId: string;
  title: string;
  imageUrl: string | null;
  price: string;
  serviceType: ServiceType;
  durationMinutes: number;
  allowSlotBooking: boolean;
  allowRequests: boolean;
  preparationMinutes: number;
  maxGuests: number;
  priceUnit: 'PER_PERSON' | 'PER_BOOKING';
  serviceRadiusKm: string | null;
  supportWindowHours: number;
  isActive: boolean;
  configured: boolean;
}

export interface ServiceSlot {
  id: string;
  listingId: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  booked: number;
  available: number;
  status: string;
}

export interface ServiceSession {
  id: string;
  sessionNumber: string;
  listingId: string;
  serviceType: ServiceType;
  title: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  booked: number;
  available: number;
  seatPrice: string;
  status: SessionStatus;
  meetingLink: string | null;
  meetingLinkSentAt: string | null;
  meetingLinkDueAt: string | null;
  meetingLinkMissing: boolean;
  remindersSentAt: string | null;
  remainingMinutes: number | null;
  actions: string[];
  venue: AddressSnapshot | null;
}

export const SERVICE_TYPE_LABEL: Record<ServiceType, string> = {
  AT_PROVIDER_LOCATION: 'At provider’s location',
  AT_CUSTOMER_LOCATION: 'At customer’s location',
  DINE_IN: 'Dine-in',
  CONSULTING: 'Visit / consulting',
  EVENT: 'Event',
  WORKSHOP: 'Workshop',
  ONLINE: 'Online',
};

export const BOOKING_TABS: { key: BookingQueue; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'REQUESTS', label: 'Requests' },
  { key: 'TODAY', label: 'Today' },
  { key: 'ONGOING', label: 'Ongoing' },
  { key: 'UPCOMING', label: 'Upcoming' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
];
