import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser, type AuthUser } from '@/core/decorators/current-user.decorator';
import { GqlAuthGuard } from '@/core/guards/gql-auth.guard';
import { BookingActionInput, BookingReasonInput, BookServiceInput, BookSessionInput, ProposeBookingTimeInput, RespondToProposalInput } from '../dto/inputs/booking.inputs';
import { ServiceBookingPageType, ServiceBookingType, ServiceBusyTimeType, ServiceOfferingType, ServiceSessionType, ServiceSlotType } from '../dto/types/booking.type';
import { BookingQueryService } from '../services/booking-query.service';
import { ServiceBookingsService } from '../services/service-bookings.service';
import { ServiceOfferingsService } from '../services/service-offerings.service';
import { ServiceSessionsService } from '../services/service-sessions.service';

/** Customer-facing service booking API (book, my bookings, respond to time changes, reschedule, cancel). */
@Resolver(() => ServiceBookingType)
@UseGuards(GqlAuthGuard)
export class CustomerBookingsResolver {
  constructor(
    private readonly offerings: ServiceOfferingsService,
    private readonly bookings: ServiceBookingsService,
    private readonly sessions: ServiceSessionsService,
    private readonly query: BookingQueryService,
  ) {}

  @Query(() => [ServiceOfferingType])
  bookableServices(@Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.offerings.listBookable(orqspaceId);
  }

  /** Open future slots. With `includeBooked`, slots with no room left are listed too (available = 0) so they show as booked. */
  @Query(() => [ServiceSlotType])
  serviceSlots(
    @Args('listingId', { type: () => ID }) listingId: string,
    @Args('from') from: Date,
    @Args('to') to: Date,
    @Args('includeBooked', { type: () => Boolean, defaultValue: false }) includeBooked: boolean,
  ) {
    return this.offerings.slots(listingId, from, to, false, includeBooked);
  }

  /** Times already booked for a one-at-a-time service, shown as unavailable before the customer picks a time. */
  @Query(() => [ServiceBusyTimeType])
  serviceBusyTimes(@Args('listingId', { type: () => ID }) listingId: string, @Args('from') from: Date, @Args('to') to: Date) {
    return this.offerings.busyTimes(listingId, from, to);
  }

  @Query(() => [ServiceSessionType])
  bookableSessions(@Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.sessions.listPublished(orqspaceId);
  }

  @Mutation(() => ServiceBookingType)
  bookService(@CurrentUser() user: AuthUser, @Args('input') input: BookServiceInput) {
    return this.bookings.book(user, input);
  }

  @Mutation(() => ServiceBookingType)
  bookSessionSeat(@CurrentUser() user: AuthUser, @Args('input') input: BookSessionInput) {
    return this.sessions.bookSeat(user, input);
  }

  @Query(() => ServiceBookingPageType)
  myServiceBookings(@CurrentUser() user: AuthUser, @Args('page', { type: () => Int, defaultValue: 1 }) page: number) {
    return this.query.listForCustomer(user, Math.max(1, page));
  }

  @Query(() => ServiceBookingType)
  myServiceBooking(@CurrentUser() user: AuthUser, @Args('bookingId', { type: () => ID }) bookingId: string) {
    return this.query.getForCustomer(user, bookingId);
  }

  /** Propose another time / ask to reschedule a confirmed booking. */
  @Mutation(() => ServiceBookingType)
  proposeMyBookingTime(@CurrentUser() user: AuthUser, @Args('input') input: ProposeBookingTimeInput) {
    return this.bookings.propose(user, input, 'CUSTOMER');
  }

  /** Accept / decline the workspace's proposed time. */
  @Mutation(() => ServiceBookingType)
  respondToWorkspaceProposal(@CurrentUser() user: AuthUser, @Args('input') input: RespondToProposalInput) {
    return this.bookings.respond(user, input, 'CUSTOMER');
  }

  @Mutation(() => ServiceBookingType)
  cancelMyServiceBooking(@CurrentUser() user: AuthUser, @Args('input') input: BookingReasonInput) {
    return this.bookings.cancelByCustomer(user, input);
  }

  @Mutation(() => ServiceBookingType)
  markArrivedForBooking(@CurrentUser() user: AuthUser, @Args('input') input: BookingActionInput) {
    return this.bookings.customerArrived(user, input);
  }
}
