import { UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentUser, type AuthUser } from '@/core/decorators/current-user.decorator';
import { GqlAuthGuard } from '@/core/guards/gql-auth.guard';
import {
  AssignBookingStaffInput,
  BookingActionInput,
  BookingReasonInput,
  CompleteBookingInput,
  CreateServiceInput,
  CreateServiceSlotsInput,
  OrqspaceBookingsFilterInput,
  ProposeBookingTimeInput,
  RespondToProposalInput,
  StartBookingPreparationInput,
  UpsertServiceOfferingInput,
} from '../dto/inputs/booking.inputs';
import { BookingEventType, BookingSummaryType, ServiceBookingPageType, ServiceBookingType, ServiceOfferingType, ServiceSlotType } from '../dto/types/booking.type';
import { BookingQueryService } from '../services/booking-query.service';
import { ServiceBookingsService } from '../services/service-bookings.service';
import { ServiceOfferingsService } from '../services/service-offerings.service';

/** Workspace Bookings page: service set-up, slots, the booking queue and every booking step. */
@Resolver(() => ServiceBookingType)
@UseGuards(GqlAuthGuard)
export class WorkspaceBookingsResolver {
  constructor(
    private readonly offerings: ServiceOfferingsService,
    private readonly bookings: ServiceBookingsService,
    private readonly query: BookingQueryService,
  ) {}

  @Query(() => [ServiceOfferingType])
  orqspaceServiceOfferings(@CurrentUser() user: AuthUser, @Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.offerings.listForWorkspace(user, orqspaceId);
  }

  /** "Create new service" from the Bookings page. */
  @Mutation(() => ServiceOfferingType)
  createService(@CurrentUser() user: AuthUser, @Args('input') input: CreateServiceInput) {
    return this.offerings.create(user, input);
  }

  @Mutation(() => ServiceOfferingType)
  upsertServiceOffering(@CurrentUser() user: AuthUser, @Args('input') input: UpsertServiceOfferingInput) {
    return this.offerings.upsert(user, input);
  }

  @Mutation(() => [ServiceSlotType])
  createServiceSlots(@CurrentUser() user: AuthUser, @Args('input') input: CreateServiceSlotsInput) {
    return this.offerings.createSlots(user, input);
  }

  @Mutation(() => ServiceSlotType)
  closeServiceSlot(@CurrentUser() user: AuthUser, @Args('slotId', { type: () => ID }) slotId: string) {
    return this.offerings.closeSlot(user, slotId);
  }

  @Query(() => [ServiceSlotType])
  orqspaceServiceSlots(@CurrentUser() user: AuthUser, @Args('listingId', { type: () => ID }) listingId: string, @Args('from') from: Date, @Args('to') to: Date) {
    return this.offerings.slotsForWorkspace(user, listingId, from, to);
  }

  @Query(() => ServiceBookingPageType)
  orqspaceBookings(@CurrentUser() user: AuthUser, @Args('filter') filter: OrqspaceBookingsFilterInput) {
    return this.query.listForWorkspace(user, filter);
  }

  @Query(() => ServiceBookingType)
  orqspaceBooking(@CurrentUser() user: AuthUser, @Args('bookingId', { type: () => ID }) bookingId: string) {
    return this.query.getForWorkspace(user, bookingId);
  }

  @Query(() => BookingSummaryType)
  orqspaceBookingSummary(@CurrentUser() user: AuthUser, @Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.query.summary(user, orqspaceId);
  }

  @Mutation(() => ServiceBookingType)
  acceptBooking(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.accept(user, input);
  }

  @Mutation(() => ServiceBookingType)
  rejectBooking(@CurrentUser() user: AuthUser, @Args('input') input: BookingReasonInput) {
    return this.bookings.reject(user, input);
  }

  /** "Req time change" → "Send request": propose a new date & time to the customer. */
  @Mutation(() => ServiceBookingType)
  proposeBookingTime(@CurrentUser() user: AuthUser, @Args('input') input: ProposeBookingTimeInput) {
    return this.bookings.propose(user, input, 'WORKSPACE');
  }

  /** Accept / decline the customer's proposed time (reschedule request). */
  @Mutation(() => ServiceBookingType)
  respondToCustomerProposal(@CurrentUser() user: AuthUser, @Args('input') input: RespondToProposalInput) {
    return this.bookings.respond(user, input, 'WORKSPACE');
  }

  /** At the customer's location: name and phone of the person going to the customer. */
  @Mutation(() => ServiceBookingType)
  assignBookingStaff(@CurrentUser() user: AuthUser, @Args('input') input: AssignBookingStaffInput) {
    return this.bookings.assignStaff(user, input);
  }

  @Mutation(() => ServiceBookingType)
  startBookingPreparation(@CurrentUser() user: AuthUser, @Args('input') input: StartBookingPreparationInput) {
    return this.bookings.startPreparation(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markBookingReady(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.markReady(user, input);
  }

  @Mutation(() => ServiceBookingType)
  startBookingTravel(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.startTravel(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markArrivedAtCustomer(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.arrivedAtCustomer(user, input);
  }

  @Mutation(() => ServiceBookingType)
  startBookingService(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.startService(user, input);
  }

  @Mutation(() => ServiceBookingType)
  completeBookingService(@CurrentUser() user: AuthUser, @Args('input') input: CompleteBookingInput) {
    return this.bookings.completeService(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markBookingNoShow(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.markNoShow(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markBookingCustomerArrived(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.workspaceCustomerArrived(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markBookingPaid(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.markPaid(user, input);
  }

  @Mutation(() => ServiceBookingType)
  cancelBookingByWorkspace(@CurrentUser() user: AuthUser, @Args('input') input: BookingReasonInput) {
    return this.bookings.cancelByWorkspace(user, input);
  }

  /** Timeline (parent access was authorized by the query that returned the booking). */
  @ResolveField(() => [BookingEventType])
  events(@Parent() booking: ServiceBookingType) {
    return this.query.events(booking.id);
  }
}
