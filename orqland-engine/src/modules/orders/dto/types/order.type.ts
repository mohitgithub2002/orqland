import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import type {
  ActorRole,
  OrderFulfilmentMethod,
  OrderPaymentKind,
  OrderPaymentMethod,
  OrderPaymentRecordStatus,
  OrderPaymentStatus,
  OrderRequestedFulfilment,
  OrderStatus,
} from '@/infrastructure/database/schema';
import type { OrderDeliveryType } from '../../helpers/order-stages';
import {
  ActorRoleGql,
  OrderDeliveryTypeGql,
  OrderFulfilmentMethodGql,
  OrderPaymentKindGql,
  OrderPaymentMethodGql,
  OrderPaymentRecordStatusGql,
  OrderPaymentStatusGql,
  OrderRequestedFulfilmentGql,
  OrderStatusGql,
} from '../enums/order.enums';

@ObjectType('AddressSnapshot')
export class AddressSnapshotType {
  @Field(() => String, { nullable: true }) recipientName: string | null;
  @Field(() => String, { nullable: true }) recipientPhone: string | null;
  @Field(() => String, { nullable: true }) doorNo: string | null;
  @Field(() => String, { nullable: true }) street: string | null;
  @Field(() => String, { nullable: true }) landmark: string | null;
  @Field(() => String, { nullable: true }) city: string | null;
  @Field(() => String, { nullable: true }) district: string | null;
  @Field(() => String, { nullable: true }) state: string | null;
  @Field(() => String, { nullable: true }) country: string | null;
  @Field(() => String, { nullable: true }) pincode: string | null;
  @Field(() => Number, { nullable: true }) latitude: number | null;
  @Field(() => Number, { nullable: true }) longitude: number | null;
}

@ObjectType('BuyerSnapshot')
export class BuyerSnapshotType {
  @Field() name: string;
  @Field(() => String, { nullable: true }) phone: string | null;
  @Field(() => String, { nullable: true }) email: string | null;
  @Field() orqUserId: string;
}

@ObjectType('OrderItem')
export class OrderItemType {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) listingId: string | null;
  @Field(() => ID, { nullable: true }) variantId: string | null;
  @Field() listingType: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) variantLabel: string | null;
  @Field(() => String, { nullable: true }) sku: string | null;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  @Field(() => Int) quantity: number;
  @Field() unitBasePrice: string;
  @Field() gstPercentage: string;
  @Field() unitGst: string;
  @Field() unitTotalPrice: string;
  @Field() lineTotal: string;
  /** Remaining stock of the ordered variant (LIMITED inventory only), shown on new-order cards. */
  @Field(() => Int, { nullable: true }) stockRemaining?: number | null;
}

@ObjectType('OrderStatusHistoryEntry')
export class OrderStatusHistoryType {
  @Field(() => ID) id: string;
  @Field(() => OrderStatusGql, { nullable: true }) fromStatus: OrderStatus | null;
  @Field(() => OrderStatusGql) toStatus: OrderStatus;
  @Field(() => ActorRoleGql) actorRole: ActorRole;
  @Field(() => String, { nullable: true }) actorName: string | null;
  @Field(() => String, { nullable: true }) reason: string | null;
  @Field() createdAt: Date;
}

@ObjectType('OrderPayment')
export class OrderPaymentType {
  @Field(() => ID) id: string;
  @Field(() => OrderPaymentKindGql) kind: OrderPaymentKind;
  @Field(() => OrderPaymentMethodGql) method: OrderPaymentMethod;
  @Field(() => OrderPaymentRecordStatusGql) status: OrderPaymentRecordStatus;
  @Field() amount: string;
  @Field(() => String, { nullable: true }) provider: string | null;
  @Field(() => String, { nullable: true }) providerReference: string | null;
  @Field(() => String, { nullable: true }) failureReason: string | null;
  @Field() occurredAt: Date;
}

@ObjectType('FulfilmentEstimate')
export class FulfilmentEstimateType {
  @Field(() => Int) preparationMinutes: number;
  @Field(() => Int) assignmentMinutes: number;
  @Field(() => Int) handoverMinutes: number;
  @Field(() => Int) travelMinutes: number;
  @Field(() => Float, { nullable: true }) distanceKm: number | null;
  /** MAPBOX | ESTIMATE | NONE (pickup) */
  @Field() routeSource: string;
  @Field(() => Int) totalMinutes: number;
}

@ObjectType('OrderStage')
export class OrderStageType {
  @Field() key: string;
  @Field() label: string;
  @Field(() => String, { nullable: true }) description: string | null;
  @Field(() => Date, { nullable: true }) at: Date | null;
  /** DONE | CURRENT | PENDING */
  @Field() state: string;
}

@ObjectType('Order')
export class OrderType {
  @Field(() => ID) id: string;
  @Field() orderNumber: string;
  @Field(() => ID) checkoutId: string;
  @Field(() => ID) customerId: string;
  @Field(() => ID) orqspaceId: string;
  @Field(() => OrderStatusGql) orderStatus: OrderStatus;
  @Field(() => OrderPaymentMethodGql) paymentMethod: OrderPaymentMethod;
  @Field(() => OrderPaymentStatusGql) paymentStatus: OrderPaymentStatus;
  @Field(() => OrderRequestedFulfilmentGql) requestedFulfilment: OrderRequestedFulfilment;
  @Field(() => OrderFulfilmentMethodGql, { nullable: true }) fulfilmentMethod: OrderFulfilmentMethod | null;
  @Field() currency: string;
  @Field() subtotalBase: string;
  @Field() totalGst: string;
  @Field() deliveryFee: string;
  @Field() discountTotal: string;
  @Field() totalAmount: string;
  @Field(() => BuyerSnapshotType) buyerSnapshot: BuyerSnapshotType;
  @Field(() => AddressSnapshotType, { nullable: true }) deliveryAddressSnapshot: AddressSnapshotType | null;
  @Field(() => String, { nullable: true }) customerNote: string | null;
  @Field(() => String, { nullable: true }) rejectionReason: string | null;
  @Field(() => String, { nullable: true }) cancellationReason: string | null;
  @Field(() => ActorRoleGql, { nullable: true }) cancelledByRole: ActorRole | null;
  @Field(() => Date, { nullable: true }) acceptedAt: Date | null;
  @Field(() => Date, { nullable: true }) preparingAt: Date | null;
  @Field(() => Date, { nullable: true }) readyAt: Date | null;
  @Field(() => Date, { nullable: true }) dispatchedAt: Date | null;
  @Field(() => Date, { nullable: true }) deliveredAt: Date | null;
  @Field(() => Date, { nullable: true }) completedAt: Date | null;
  @Field(() => Date, { nullable: true }) cancelledAt: Date | null;
  /** Customer-requested delivery / pickup time (null = as soon as possible). */
  @Field(() => Date, { nullable: true }) scheduledFor: Date | null;
  /** Preparation timer: minutes set by the workspace and the current deadline ("ENDS IN"). */
  @Field(() => Int, { nullable: true }) preparationMinutes: number | null;
  @Field(() => Date, { nullable: true }) preparationDueAt: Date | null;
  /** REQUESTED | APPROVED | DECLINED — customer cancellation request after acceptance. */
  @Field(() => String, { nullable: true }) cancelRequestStatus: string | null;
  @Field(() => Date, { nullable: true }) cancelRequestedAt: Date | null;
  @Field(() => String, { nullable: true }) cancelRequestReason: string | null;
  @Field(() => String, { nullable: true }) cancelRequestResolution: string | null;
  /** Agreed pickup date for a requested return (YYYY-MM-DD). */
  @Field(() => String, { nullable: true }) returnPickupDate: string | null;
  /** STANDARD_DELIVERY | SCHEDULED_DELIVERY | PICKUP | SCHEDULED_PICKUP */
  @Field(() => OrderDeliveryTypeGql) deliveryType: OrderDeliveryType;
  /** Workspace timezone (IANA) — scheduling and delays are shown in it. */
  @Field() timezone: string;
  @Field(() => Date, { nullable: true }) scheduleConfirmedAt: Date | null;
  /** When a scheduled order leaves Upcoming (scheduled time − ORDER_SCHEDULE_LEAD_MINUTES). */
  @Field(() => Date, { nullable: true }) scheduleWindowOpensAt?: Date | null;
  @Field(() => Date, { nullable: true }) scheduleWindowOpenedAt: Date | null;
  /** The promised completion time the order is measured against. */
  @Field(() => Date, { nullable: true }) expectedCompletionAt: Date | null;
  @Field(() => FulfilmentEstimateType, { nullable: true }) fulfilmentEstimate: FulfilmentEstimateType | null;
  /** Minutes left until the promised time (null when not applicable or already late). */
  @Field(() => Int, { nullable: true }) remainingMinutes?: number | null;
  /** "Delayed by X minutes" — grows until completion, then frozen. */
  @Field(() => Int) delayMinutes?: number;
  @Field() isDelayed?: boolean;
  /** Start Preparation pre-selects this (longest per-product time, else the workspace default). */
  @Field(() => Int) suggestedPreparationMinutes?: number;
  @Field(() => Date, { nullable: true }) agentAssignedAt: Date | null;
  @Field(() => Date, { nullable: true }) customerArrivedAt: Date | null;
  @Field(() => Date, { nullable: true }) pickupVerifiedAt: Date | null;
  /** OTP | ORDER_REFERENCE */
  @Field(() => String, { nullable: true }) pickupVerificationMethod: string | null;
  @Field(() => Date, { nullable: true }) deliveryRecalledAt: Date | null;
  @Field(() => String, { nullable: true }) recallReason: string | null;
  /** A recalled order can be reassigned or cancelled once this is set. */
  @Field(() => Date, { nullable: true }) returnedToWorkspaceAt: Date | null;
  /** Returns can be requested until this time (null = no limit / not delivered yet). */
  @Field(() => Date, { nullable: true }) returnWindowEndsAt?: Date | null;
  /** Successful payments minus refunds — what a refund would return. */
  @Field({ nullable: true }) amountPaid?: string;
  @Field(() => Int) version: number;
  @Field() createdAt: Date;
  @Field() updatedAt: Date;
  @Field(() => [OrderItemType]) items: OrderItemType[];
  @Field(() => Int) itemCount: number;
  /** Status transitions the calling workspace may perform next (drives action buttons). */
  @Field(() => [OrderStatusGql]) allowedNextStatuses: OrderStatus[];
}

@ObjectType('OrderPage')
export class OrderPageType {
  @Field(() => [OrderType]) items: OrderType[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType('OrderStatusCount')
export class OrderStatusCountType {
  @Field(() => OrderStatusGql) status: OrderStatus;
  @Field(() => Int) count: number;
}

@ObjectType('PlaceOrderResult')
export class PlaceOrderResultType {
  @Field(() => ID) checkoutId: string;
  @Field(() => [OrderType]) orders: OrderType[];
  /** True when an earlier request with the same idempotency key already created these orders. */
  @Field() replayed: boolean;
}

@ObjectType('CheckoutAddress')
export class CheckoutAddressType extends AddressSnapshotType {
  @Field(() => ID) id: string;
  @Field() addressType: string;
  @Field() isPrimary: boolean;
}

@ObjectType('OrderQueueCount')
export class OrderQueueCountType {
  /** ALL | NEW | UPCOMING | PROCESSING | ONGOING | COMPLETED | CANCELLED | SUPPORT */
  @Field() queue: string;
  @Field(() => Int) count: number;
}

/** Summary cards (this calendar month, Asia/Kolkata) and tab counts. */
@ObjectType('OrderSummary')
export class OrderSummaryType {
  @Field() totalSales: string;
  @Field(() => Float, { nullable: true }) totalSalesChangePercent: number | null;
  @Field(() => Int) ongoingOrders: number;
  @Field(() => Int) newOrdersToday: number;
  /** Orders still being fulfilled past their promised time. */
  @Field(() => Int) delayedOrders: number;
  @Field() timezone: string;
  @Field(() => Int) completedOrders: number;
  @Field(() => Float, { nullable: true }) completedChangePercent: number | null;
  @Field(() => [OrderQueueCountType]) tabs: OrderQueueCountType[];
}
