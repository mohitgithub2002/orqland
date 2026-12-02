import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { BookingMode, OrderPaymentMethod, PriceUnit, ServiceType } from '@/infrastructure/database/schema';
import { OrderPaymentMethodGql } from '@/modules/orders/dto/enums/order.enums';
import { BookingQueueGql, ServiceTypeGql } from '../enums/booking.enums';
import type { BookingQueue } from '../../helpers/booking-queues';

const KEY = /^[A-Za-z0-9_-]{8,64}$/;

@InputType()
export class UpsertServiceOfferingInput {
  @Field(() => ID) @IsUUID() listingId: string;
  @Field(() => ServiceTypeGql) @IsIn(Object.keys(ServiceTypeGql)) serviceType: ServiceType;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(5) @Max(1440) durationMinutes?: number;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowSlotBooking?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowRequests?: boolean;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(480) preparationMinutes?: number;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(500) maxGuests?: number;
  /** PER_PERSON | PER_BOOKING */
  @Field({ nullable: true }) @IsOptional() @IsIn(['PER_PERSON', 'PER_BOOKING']) priceUnit?: PriceUnit;
  @Field({ nullable: true }) @IsOptional() @IsNumber() @Min(0) @Max(500) serviceRadiusKm?: number;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(720) supportWindowHours?: number;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

/** "Create new service": a SERVICE listing and how it is booked, in one step. */
@InputType()
export class CreateServiceInput {
  @Field(() => ID) @IsUUID() orqspaceId: string;
  @Field() @IsString() @MinLength(2) @MaxLength(255) title: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(2000) description?: string;
  /** Price customers pay (per person or per booking, see priceUnit). */
  @Field() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000) price: number;
  @Field(() => ServiceTypeGql) @IsIn(Object.keys(ServiceTypeGql)) serviceType: ServiceType;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(5) @Max(1440) durationMinutes?: number;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowSlotBooking?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsBoolean() allowRequests?: boolean;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(500) maxGuests?: number;
  @Field({ nullable: true }) @IsOptional() @IsIn(['PER_PERSON', 'PER_BOOKING']) priceUnit?: PriceUnit;
  @Field({ nullable: true }) @IsOptional() @IsNumber() @Min(0) @Max(500) serviceRadiusKm?: number;
}

@InputType()
export class CreateServiceSlotsInput {
  @Field(() => ID) @IsUUID() listingId: string;
  /** Slot start times; each slot lasts the service duration. */
  @Field(() => [Date]) @ArrayMinSize(1) @ArrayMaxSize(200) @IsDate({ each: true }) @Type(() => Date) startTimes: Date[];
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) @Max(500) capacity: number = 1;
}

@InputType()
export class BookServiceInput {
  /** Client-generated; retries with the same key return the original booking. */
  @Field() @Matches(KEY) idempotencyKey: string;
  @Field(() => ID) @IsUUID() listingId: string;
  /** Predefined slot booking. Omit to send a request for `requestedStart`–`requestedEnd`. */
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() slotId?: string;
  @Field({ nullable: true }) @IsOptional() @IsDate() requestedStart?: Date;
  /** Optional end of the requested window (e.g. 6 AM – 11 AM); defaults to start + duration. */
  @Field({ nullable: true }) @IsOptional() @IsDate() requestedEnd?: Date;
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) @Max(500) guests: number = 1;
  @Field(() => OrderPaymentMethodGql) @IsIn(Object.keys(OrderPaymentMethodGql)) paymentMethod: OrderPaymentMethod;
  /** Required for services at the customer's location. */
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() addressId?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class BookSessionInput {
  @Field() @Matches(KEY) idempotencyKey: string;
  @Field(() => ID) @IsUUID() sessionId: string;
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) @Max(50) guests: number = 1;
  @Field(() => OrderPaymentMethodGql) @IsIn(Object.keys(OrderPaymentMethodGql)) paymentMethod: OrderPaymentMethod;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class BookingActionInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class BookingReasonInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field() @IsString() @MinLength(3) @MaxLength(500) reason: string;
}

/** "Req time change" (workspace) / "Propose another time" and reschedule requests (customer). */
@InputType()
export class ProposeBookingTimeInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field({ nullable: true }) @IsOptional() @IsDate() start?: Date;
  /** Defaults to start + the service duration. */
  @Field({ nullable: true }) @IsOptional() @IsDate() end?: Date;
  /** Propose one of the workspace's published slots instead of a free time. */
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() slotId?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class RespondToProposalInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field() @IsBoolean() accept: boolean;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class StartBookingPreparationInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field(() => Int, { nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(480) preparationMinutes?: number;
}

@InputType()
export class CompleteBookingInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  /** Cash collected for a cash-on-delivery booking. */
  @Field({ nullable: true }) @IsOptional() @IsBoolean() paymentCollected?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@InputType()
export class OrqspaceBookingsFilterInput {
  @Field(() => ID) @IsUUID() orqspaceId: string;
  @Field(() => BookingQueueGql, { nullable: true }) @IsOptional() @IsIn(Object.keys(BookingQueueGql)) queue?: BookingQueue;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) page: number = 1;
  @Field(() => Int, { defaultValue: 12 }) @IsInt() @Min(1) @Max(100) pageSize: number = 12;
}

@InputType()
export class CreateServiceSessionInput {
  @Field(() => ID) @IsUUID() listingId: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(255) title?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @Field() @IsDate() startsAt: Date;
  @Field() @IsDate() endsAt: Date;
  @Field(() => Int) @IsInt() @Min(1) @Max(100000) capacity: number;
  /** Defaults to the listing price. */
  @Field({ nullable: true }) @IsOptional() @Matches(/^\d{1,10}(\.\d{1,2})?$/) seatPrice?: string;
  @Field({ nullable: true }) @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(1000) meetingLink?: string;
}

@InputType()
export class SessionActionInput {
  @Field(() => ID) @IsUUID() sessionId: string;
}

@InputType()
export class SessionMeetingLinkInput {
  @Field(() => ID) @IsUUID() sessionId: string;
  @Field() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(1000) meetingLink: string;
  /** Also send it to the participants now. */
  @Field({ defaultValue: false }) @IsBoolean() send: boolean = false;
}

@InputType()
export class SessionReasonInput {
  @Field(() => ID) @IsUUID() sessionId: string;
  @Field() @IsString() @MinLength(3) @MaxLength(500) reason: string;
}

export type { BookingMode };

/** At the customer's location: who goes to the customer (name and phone only). */
@InputType()
export class AssignBookingStaffInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field() @IsString() @MinLength(2) @MaxLength(150) name: string;
  @Field() @Matches(/^[+\d][\d\s-]{6,18}$/, { message: 'Enter a valid phone number' }) phone: string;
}
