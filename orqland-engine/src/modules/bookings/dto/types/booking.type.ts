import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import type { ActorRole, BookingMode, OrderPaymentMethod, ServiceBookingStatus, ServiceSessionStatus, ServiceType } from '@/infrastructure/database/schema';
import { ActorRoleGql, OrderPaymentMethodGql } from '@/modules/orders/dto/enums/order.enums';
import { AddressSnapshotType, BuyerSnapshotType } from '@/modules/orders/dto/types/order.type';
import { BookingModeGql, ServiceBookingStatusGql, ServiceSessionStatusGql, ServiceTypeGql } from '../enums/booking.enums';

@ObjectType('ServiceOffering')
export class ServiceOfferingType {
  @Field(() => ID) listingId: string;
  @Field(() => ID) orqspaceId: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  @Field() price: string;
  @Field(() => ServiceTypeGql) serviceType: ServiceType;
  @Field(() => Int) durationMinutes: number;
  @Field() allowSlotBooking: boolean;
  @Field() allowRequests: boolean;
  @Field(() => Int) preparationMinutes: number;
  @Field(() => Int) maxGuests: number;
  @Field() priceUnit: string;
  @Field(() => String, { nullable: true }) serviceRadiusKm: string | null;
  @Field(() => Int) supportWindowHours: number;
  @Field() isActive: boolean;
  /** False until the workspace has configured how the listing is booked. */
  @Field() configured: boolean;
}

@ObjectType('ServiceSlot')
export class ServiceSlotType {
  @Field(() => ID) id: string;
  @Field(() => ID) listingId: string;
  @Field() startsAt: Date;
  @Field() endsAt: Date;
  @Field(() => Int) capacity: number;
  @Field(() => Int) booked: number;
  @Field(() => Int) available: number;
  @Field() status: string;
}

@ObjectType('BookingEvent')
export class BookingEventType {
  @Field(() => ID) id: string;
  @Field(() => ServiceBookingStatusGql, { nullable: true }) fromStatus: ServiceBookingStatus | null;
  @Field(() => ServiceBookingStatusGql) toStatus: ServiceBookingStatus;
  @Field(() => ActorRoleGql) actorRole: ActorRole;
  @Field(() => String, { nullable: true }) reason: string | null;
  @Field() createdAt: Date;
}

@ObjectType('ServiceBooking')
export class ServiceBookingType {
  @Field(() => ID) id: string;
  @Field() bookingNumber: string;
  @Field(() => ID) orqspaceId: string;
  @Field(() => ID, { nullable: true }) listingId: string | null;
  @Field(() => ID) customerId: string;
  @Field(() => ID, { nullable: true }) slotId: string | null;
  @Field(() => ID, { nullable: true }) sessionId: string | null;
  @Field(() => ServiceTypeGql) serviceType: ServiceType;
  @Field(() => BookingModeGql) mode: BookingMode;
  @Field(() => ServiceBookingStatusGql) status: ServiceBookingStatus;
  /** Figma status title, e.g. GETTING READY / SERVICE IN-PROGRESS. */
  @Field() statusTitle: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  @Field(() => Int) durationMinutes: number;
  @Field(() => Int) guests: number;
  @Field() priceUnit: string;
  @Field() unitPrice: string;
  @Field() totalAmount: string;
  @Field() currency: string;
  @Field(() => OrderPaymentMethodGql) paymentMethod: OrderPaymentMethod;
  @Field() paymentStatus: string;
  @Field(() => BuyerSnapshotType) customerSnapshot: BuyerSnapshotType;
  @Field(() => AddressSnapshotType, { nullable: true }) serviceAddress: AddressSnapshotType | null;
  @Field(() => String, { nullable: true }) distanceKm: string | null;
  @Field(() => Int, { nullable: true }) travelMinutes: number | null;
  /** At the customer's location: the person sent to the customer (no GPS tracking). */
  @Field(() => String, { nullable: true }) assignedStaffName: string | null;
  @Field(() => String, { nullable: true }) assignedStaffPhone: string | null;
  @Field(() => Date, { nullable: true }) staffAssignedAt: Date | null;
  /** Directions to the customer's address — the link the workspace copies / shares with the assigned person. */
  @Field(() => String, { nullable: true }) navigationUrl: string | null;
  @Field(() => String, { nullable: true }) customerNote: string | null;
  @Field() requestedStart: Date;
  @Field() requestedEnd: Date;
  @Field(() => Date, { nullable: true }) scheduledStart: Date | null;
  @Field(() => Date, { nullable: true }) scheduledEnd: Date | null;
  @Field(() => Date, { nullable: true }) proposedStart: Date | null;
  @Field(() => Date, { nullable: true }) proposedEnd: Date | null;
  @Field(() => ID, { nullable: true }) proposedSlotId: string | null;
  @Field(() => ActorRoleGql, { nullable: true }) proposedByRole: ActorRole | null;
  @Field(() => String, { nullable: true }) proposalNote: string | null;
  @Field(() => String, { nullable: true }) proposalStatus: string | null;
  @Field(() => Date, { nullable: true }) proposedAt: Date | null;
  @Field(() => Int) proposalCount: number;
  @Field(() => Date, { nullable: true }) acceptedAt: Date | null;
  @Field(() => Date, { nullable: true }) confirmedAt: Date | null;
  @Field(() => Date, { nullable: true }) preparationStartedAt: Date | null;
  @Field(() => Int, { nullable: true }) preparationMinutes: number | null;
  @Field(() => Date, { nullable: true }) readyAt: Date | null;
  @Field(() => Date, { nullable: true }) travelStartedAt: Date | null;
  @Field(() => Date, { nullable: true }) arrivedAt: Date | null;
  @Field(() => Date, { nullable: true }) customerArrivedAt: Date | null;
  @Field(() => Date, { nullable: true }) serviceStartedAt: Date | null;
  @Field(() => Date, { nullable: true }) completedAt: Date | null;
  @Field(() => String, { nullable: true }) rejectionReason: string | null;
  @Field(() => Date, { nullable: true }) cancelledAt: Date | null;
  @Field(() => String, { nullable: true }) cancellationReason: string | null;
  @Field(() => ActorRoleGql, { nullable: true }) cancelledByRole: ActorRole | null;
  @Field() createdAt: Date;
  @Field() updatedAt: Date;
  /** The time the booking is for: confirmed time, else the requested start. */
  @Field() startsAt: Date;
  @Field() endsAt: Date;
  /** In progress: minutes left of the service ("Remaining time: 20 min"); null otherwise. */
  @Field(() => Int, { nullable: true }) remainingMinutes: number | null;
  /** Share of the service time elapsed (0–1) for the progress bar. */
  @Field(() => Float, { nullable: true }) progress: number | null;
  /** Late to start: minutes past the start time while not yet started. */
  @Field(() => Int) delayMinutes: number;
  /** Completed: the customer can raise an issue until then (the ring timer on the completed card). */
  @Field(() => Date, { nullable: true }) supportWindowEndsAt: Date | null;
  /** The next service step the workspace can take, e.g. PREPARING / TRAVELLING / IN_PROGRESS. */
  @Field(() => ServiceBookingStatusGql, { nullable: true }) nextStep: ServiceBookingStatus | null;
  @Field(() => String, { nullable: true }) nextStepLabel: string | null;
  /** Set while the next step cannot be taken yet, e.g. "Start preparation" opens one hour before the booking. */
  @Field(() => Date, { nullable: true }) nextStepOpensAt: Date | null;
  /** Actions open to the viewer (ACCEPT, REJECT, PROPOSE, ACCEPT_PROPOSAL, DECLINE_PROPOSAL, CANCEL, NO_SHOW, ARRIVED). */
  @Field(() => [String]) actions: string[];
  /** Online sessions: the meeting link once it has been sent. */
  @Field(() => String, { nullable: true }) meetingLink: string | null;
  @Field(() => String, { nullable: true }) orqspaceName?: string | null;
}

@ObjectType('ServiceBookingPage')
export class ServiceBookingPageType {
  @Field(() => [ServiceBookingType]) items: ServiceBookingType[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType('BookingQueueCount')
export class BookingQueueCountType {
  @Field() queue: string;
  @Field(() => Int) count: number;
}

@ObjectType('BookingSummary')
export class BookingSummaryType {
  @Field() totalSales: string;
  @Field(() => Int) ongoing: number;
  @Field(() => Int) completed: number;
  @Field(() => Int) requests: number;
  @Field(() => Int) today: number;
  @Field(() => [BookingQueueCountType]) tabs: BookingQueueCountType[];
}

@ObjectType('ServiceSession')
export class ServiceSessionType {
  @Field(() => ID) id: string;
  @Field() sessionNumber: string;
  @Field(() => ID) orqspaceId: string;
  @Field(() => ID) listingId: string;
  @Field(() => ServiceTypeGql) serviceType: ServiceType;
  @Field() title: string;
  @Field(() => String, { nullable: true }) description: string | null;
  @Field() startsAt: Date;
  @Field() endsAt: Date;
  @Field(() => Int) capacity: number;
  @Field(() => Int) booked: number;
  @Field(() => Int) available: number;
  @Field() seatPrice: string;
  @Field(() => ServiceSessionStatusGql) status: ServiceSessionStatus;
  @Field(() => AddressSnapshotType, { nullable: true }) venue: AddressSnapshotType | null;
  /** Workspace only; participants see it on their booking once sent. */
  @Field(() => String, { nullable: true }) meetingLink: string | null;
  @Field(() => Date, { nullable: true }) meetingLinkAddedAt: Date | null;
  @Field(() => Date, { nullable: true }) meetingLinkSentAt: Date | null;
  /** Online sessions: the link must be added by then (start − SESSION_MEETING_LINK_LEAD_MINUTES). */
  @Field(() => Date, { nullable: true }) meetingLinkDueAt: Date | null;
  @Field() meetingLinkMissing: boolean;
  @Field(() => Date, { nullable: true }) remindersSentAt: Date | null;
  @Field(() => Date, { nullable: true }) publishedAt: Date | null;
  @Field(() => Date, { nullable: true }) preparationStartedAt: Date | null;
  @Field(() => Date, { nullable: true }) startedAt: Date | null;
  @Field(() => Date, { nullable: true }) completedAt: Date | null;
  @Field(() => Date, { nullable: true }) cancelledAt: Date | null;
  @Field(() => String, { nullable: true }) cancellationReason: string | null;
  /** Next lifecycle actions for the workspace: PUBLISH, START_PREPARATION, SEND_REMINDERS, ADD_MEETING_LINK, START, COMPLETE, CANCEL. */
  @Field(() => [String]) actions: string[];
  @Field(() => Int, { nullable: true }) remainingMinutes: number | null;
}

/** A time that is already booked for a one-at-a-time service (shown as unavailable; no customer details). */
@ObjectType('ServiceBusyTime')
export class ServiceBusyTimeType {
  @Field() start: Date;
  @Field() end: Date;
}
