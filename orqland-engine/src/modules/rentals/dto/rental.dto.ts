import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  rentalHandoverMethodEnum,
  rentalModeEnum,
  rentalRateUnitEnum,
  rentalReturnMethodEnum,
  rentalStatusEnum,
  type ActorRole,
  type OrderPaymentMethod,
  type RentalHandoverMethod,
  type RentalMode,
  type RentalRateUnit,
  type RentalReturnMethod,
  type RentalStatus,
} from '@/infrastructure/database/schema';
import { gqlEnumFrom } from '@/core/utils/gql-enum';
import { ActorRoleGql, OrderPaymentMethodGql } from '@/modules/orders/dto/enums/order.enums';
import { AddressSnapshotType, BuyerSnapshotType } from '@/modules/orders/dto/types/order.type';
import { RENTAL_QUEUES, type RentalQueue } from '../helpers/rental-queues';

export const RentalModeGql = gqlEnumFrom(rentalModeEnum.enumValues, 'RentalMode');
export const RentalStatusGql = gqlEnumFrom(rentalStatusEnum.enumValues, 'RentalStatus');
export const RentalHandoverMethodGql = gqlEnumFrom(rentalHandoverMethodEnum.enumValues, 'RentalHandoverMethod');
export const RentalReturnMethodGql = gqlEnumFrom(rentalReturnMethodEnum.enumValues, 'RentalReturnMethod');
export const RentalRateUnitGql = gqlEnumFrom(rentalRateUnitEnum.enumValues, 'RentalRateUnit');
export const RentalQueueGql = gqlEnumFrom(RENTAL_QUEUES, 'RentalQueue');

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

// ── inputs ─────────────────────────────────────────────────────────────────

@InputType()
export class UpsertRentalOfferingInput {
  @Field(() => ID) @IsUUID() listingId: string;
  @Field(() => RentalRateUnitGql, { nullable: true }) @IsOptional() @IsIn(Object.keys(RentalRateUnitGql)) rateUnit?: RentalRateUnit;
  @Field({ nullable: true }) @IsOptional() @Matches(MONEY) depositAmount?: string;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(365) minUnits?: number;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(720) maxUnits?: number;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowInstant?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowScheduled?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() offersDelivery?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() offersPickupReturn?: boolean;
  @Field({ nullable: true }) @IsOptional() @Matches(MONEY) lateFeePerUnit?: string;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

@InputType()
export class RequestRentalInput {
  @Field() @Matches(KEY) idempotencyKey: string;
  @Field(() => ID) @IsUUID() listingId: string;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() variantId?: string;
  /** INSTANT = requested start & end times; SCHEDULED = selected start & end. */
  @Field(() => RentalModeGql) @IsIn(Object.keys(RentalModeGql)) mode: RentalMode;
  @Field() @IsDate() startAt: Date;
  @Field() @IsDate() endAt: Date;
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) @Max(100) quantity: number = 1;
  @Field(() => RentalHandoverMethodGql) @IsIn(Object.keys(RentalHandoverMethodGql)) handoverMethod: RentalHandoverMethod;
  @Field(() => RentalReturnMethodGql) @IsIn(Object.keys(RentalReturnMethodGql)) returnMethod: RentalReturnMethod;
  /** Required for seller delivery or seller pickup. */
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() addressId?: string;
  @Field(() => OrderPaymentMethodGql) @IsIn(Object.keys(OrderPaymentMethodGql)) paymentMethod: OrderPaymentMethod;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class RentalActionInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class RentalReasonInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  @Field() @IsString() @MinLength(3) @MaxLength(500) reason: string;
}

@InputType()
export class RequestRentalExtensionInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  @Field() @IsDate() newEndAt: Date;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class RespondToExtensionInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  @Field() @IsBoolean() approve: boolean;
  /** Override the additional rental cost (defaults to the rate × the extra units). */
  @Field({ nullable: true }) @IsOptional() @Matches(MONEY) additionalAmount?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class ConfirmRentalReturnInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  /** Actual return time (defaults to now) — early closure refunds the unused units. */
  @Field({ nullable: true }) @IsOptional() @IsDate() returnedAt?: Date;
}

@InputType()
export class InspectRentalInput {
  @Field(() => ID) @IsUUID() rentalId: string;
  /** GOOD | DAMAGED | MISSING_ITEMS */
  @Field() @IsIn(['GOOD', 'DAMAGED', 'MISSING_ITEMS']) condition: 'GOOD' | 'DAMAGED' | 'MISSING_ITEMS';
  @Field({ nullable: true }) @IsOptional() @Matches(MONEY) damageAmount?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

@InputType()
export class OrqspaceRentalsFilterInput {
  @Field(() => ID) @IsUUID() orqspaceId: string;
  @Field(() => RentalQueueGql, { nullable: true }) @IsOptional() @IsIn(Object.keys(RentalQueueGql)) queue?: RentalQueue;
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) page: number = 1;
  @Field(() => Int, { defaultValue: 12 }) @IsInt() @Min(1) @Max(100) pageSize: number = 12;
}

// ── types ──────────────────────────────────────────────────────────────────

@ObjectType('RentalOffering')
export class RentalOfferingType {
  @Field(() => ID) listingId: string;
  @Field(() => ID) orqspaceId: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  /** Price per unit (the variant price). */
  @Field() rate: string;
  @Field(() => RentalRateUnitGql) rateUnit: RentalRateUnit;
  @Field() depositAmount: string;
  @Field(() => Int) minUnits: number;
  @Field(() => Int) maxUnits: number;
  @Field() allowInstant: boolean;
  @Field() allowScheduled: boolean;
  @Field() offersDelivery: boolean;
  @Field() offersPickupReturn: boolean;
  @Field() lateFeePerUnit: string;
  @Field() isActive: boolean;
  @Field() configured: boolean;
  @Field(() => Int, { nullable: true }) stock: number | null;
}

@ObjectType('RentalExtensionRequest')
export class RentalExtensionRequestType {
  @Field(() => ID) id: string;
  @Field() currentEndAt: Date;
  @Field() requestedEndAt: Date;
  @Field() additionalAmount: string;
  @Field() status: string;
  @Field(() => String, { nullable: true }) note: string | null;
  @Field(() => String, { nullable: true }) responseNote: string | null;
  @Field() requestedAt: Date;
  @Field(() => Date, { nullable: true }) respondedAt: Date | null;
}

@ObjectType('RentalEvent')
export class RentalEventType {
  @Field(() => ID) id: string;
  @Field(() => RentalStatusGql, { nullable: true }) fromStatus: RentalStatus | null;
  @Field(() => RentalStatusGql) toStatus: RentalStatus;
  @Field(() => ActorRoleGql) actorRole: ActorRole;
  @Field(() => String, { nullable: true }) reason: string | null;
  @Field() createdAt: Date;
}

@ObjectType('Rental')
export class RentalType {
  @Field(() => ID) id: string;
  @Field() rentalNumber: string;
  @Field(() => ID) orqspaceId: string;
  @Field(() => ID, { nullable: true }) listingId: string | null;
  @Field(() => ID) customerId: string;
  @Field(() => RentalModeGql) mode: RentalMode;
  @Field(() => RentalStatusGql) status: RentalStatus;
  @Field() statusTitle: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) variantLabel: string | null;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  @Field(() => Int) quantity: number;
  @Field(() => RentalRateUnitGql) rateUnit: RentalRateUnit;
  @Field() rateAmount: string;
  @Field() depositAmount: string;
  @Field() startAt: Date;
  @Field() endAt: Date;
  @Field() originalEndAt: Date;
  @Field(() => Int) units: number;
  @Field(() => RentalHandoverMethodGql) handoverMethod: RentalHandoverMethod;
  @Field(() => RentalReturnMethodGql) returnMethod: RentalReturnMethod;
  @Field(() => BuyerSnapshotType) customerSnapshot: BuyerSnapshotType;
  @Field(() => AddressSnapshotType, { nullable: true }) addressSnapshot: AddressSnapshotType | null;
  @Field(() => String, { nullable: true }) customerNote: string | null;
  @Field() baseAmount: string;
  @Field() extensionAmount: string;
  @Field() lateFeeAmount: string;
  @Field() damageAmount: string;
  @Field() adjustmentAmount: string;
  /** Final amount once closed; until then the running total. */
  @Field() totalAmount: string;
  @Field(() => String, { nullable: true }) finalAmount: string | null;
  @Field(() => OrderPaymentMethodGql) paymentMethod: OrderPaymentMethod;
  @Field() paymentStatus: string;
  @Field(() => Date, { nullable: true }) acceptedAt: Date | null;
  @Field(() => String, { nullable: true }) rejectionReason: string | null;
  @Field(() => Date, { nullable: true }) deliveryStartedAt: Date | null;
  @Field(() => Date, { nullable: true }) handedOverAt: Date | null;
  @Field(() => Date, { nullable: true }) returnPickupStartedAt: Date | null;
  @Field(() => Date, { nullable: true }) returnedAt: Date | null;
  @Field(() => Date, { nullable: true }) inspectedAt: Date | null;
  @Field(() => Date, { nullable: true }) completedAt: Date | null;
  @Field(() => Date, { nullable: true }) cancelledAt: Date | null;
  @Field(() => String, { nullable: true }) cancellationReason: string | null;
  @Field(() => String, { nullable: true }) itemCondition: string | null;
  @Field(() => String, { nullable: true }) inspectionNotes: string | null;
  @Field(() => Date, { nullable: true }) earlyClosureRequestedAt: Date | null;
  @Field(() => ActorRoleGql, { nullable: true }) earlyClosureRequestedByRole: ActorRole | null;
  @Field(() => String, { nullable: true }) earlyClosureNote: string | null;
  /** Past the return time without the return confirmed: OVERDUE. */
  @Field() isOverdue: boolean;
  @Field(() => Int) overdueMinutes: number;
  /** Active and on time: minutes until the return is due. */
  @Field(() => Int, { nullable: true }) remainingMinutes: number | null;
  @Field(() => RentalExtensionRequestType, { nullable: true }) pendingExtension: RentalExtensionRequestType | null;
  /** Actions open to the viewer. */
  @Field(() => [String]) actions: string[];
  @Field() createdAt: Date;
  @Field() updatedAt: Date;
}

@ObjectType('RentalPage')
export class RentalPageType {
  @Field(() => [RentalType]) items: RentalType[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType('RentalQueueCount')
export class RentalQueueCountType {
  @Field() queue: string;
  @Field(() => Int) count: number;
}

@ObjectType('RentalSummary')
export class RentalSummaryType {
  @Field() totalRevenue: string;
  @Field(() => Int) active: number;
  @Field(() => Int) overdue: number;
  @Field(() => Int) requests: number;
  @Field(() => [RentalQueueCountType]) tabs: RentalQueueCountType[];
}
