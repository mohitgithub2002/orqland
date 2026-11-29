import { UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentUser, type AuthUser } from '@/core/decorators/current-user.decorator';
import { GqlAuthGuard } from '@/core/guards/gql-auth.guard';
import {
  ConfirmRentalReturnInput,
  InspectRentalInput,
  OrqspaceRentalsFilterInput,
  RentalActionInput,
  RentalEventType,
  RentalOfferingType,
  RentalPageType,
  RentalReasonInput,
  RentalSummaryType,
  RentalType,
  RequestRentalExtensionInput,
  RequestRentalInput,
  RespondToExtensionInput,
  UpsertRentalOfferingInput,
} from '../dto/rental.dto';
import { RentalOfferingsService } from '../services/rental-offerings.service';
import { RentalsService } from '../services/rentals.service';

/** Rentals: workspace seller workflow and the customer's rentals. */
@Resolver(() => RentalType)
@UseGuards(GqlAuthGuard)
export class RentalsResolver {
  constructor(
    private readonly rentals: RentalsService,
    private readonly offerings: RentalOfferingsService,
  ) {}

  // ── workspace ──
  @Query(() => [RentalOfferingType])
  orqspaceRentalOfferings(@CurrentUser() user: AuthUser, @Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.offerings.listForWorkspace(user, orqspaceId);
  }

  @Mutation(() => RentalOfferingType)
  upsertRentalOffering(@CurrentUser() user: AuthUser, @Args('input') input: UpsertRentalOfferingInput) {
    return this.offerings.upsert(user, input);
  }

  @Query(() => RentalPageType)
  orqspaceRentals(@CurrentUser() user: AuthUser, @Args('filter') filter: OrqspaceRentalsFilterInput) {
    return this.rentals.listForWorkspace(user, filter);
  }

  @Query(() => RentalType)
  orqspaceRental(@CurrentUser() user: AuthUser, @Args('rentalId', { type: () => ID }) rentalId: string) {
    return this.rentals.getForWorkspace(user, rentalId);
  }

  @Query(() => RentalSummaryType)
  orqspaceRentalSummary(@CurrentUser() user: AuthUser, @Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.rentals.summary(user, orqspaceId);
  }

  @Mutation(() => RentalType) acceptRental(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.accept(user, input);
  }

  @Mutation(() => RentalType) rejectRental(@CurrentUser() user: AuthUser, @Args('input') input: RentalReasonInput) {
    return this.rentals.reject(user, input);
  }

  /** Customer pickup → confirm pickup; seller delivery → confirm delivered. */
  @Mutation(() => RentalType) confirmRentalHandover(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.confirmHandover(user, input);
  }

  @Mutation(() => RentalType) startRentalDelivery(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.startDelivery(user, input);
  }

  @Mutation(() => RentalType) respondToRentalExtension(@CurrentUser() user: AuthUser, @Args('input') input: RespondToExtensionInput) {
    return this.rentals.respondToExtension(user, input);
  }

  @Mutation(() => RentalType) closeRentalEarly(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.requestEarlyClosure(user, input, 'WORKSPACE');
  }

  @Mutation(() => RentalType) startRentalReturnPickup(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.startReturnPickup(user, input);
  }

  /** Confirm item returned / collected, with the actual return time. */
  @Mutation(() => RentalType) confirmRentalReturn(@CurrentUser() user: AuthUser, @Args('input') input: ConfirmRentalReturnInput) {
    return this.rentals.confirmReturn(user, input);
  }

  @Mutation(() => RentalType) inspectRental(@CurrentUser() user: AuthUser, @Args('input') input: InspectRentalInput) {
    return this.rentals.inspect(user, input);
  }

  @Mutation(() => RentalType) markRentalPaid(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.markPaid(user, input);
  }

  @Mutation(() => RentalType) cancelRentalByWorkspace(@CurrentUser() user: AuthUser, @Args('input') input: RentalReasonInput) {
    return this.rentals.cancel(user, input, 'WORKSPACE');
  }

  // ── customer ──
  @Query(() => [RentalOfferingType])
  rentableItems(@Args('orqspaceId', { type: () => ID }) orqspaceId: string) {
    return this.offerings.listRentable(orqspaceId);
  }

  @Mutation(() => RentalType) requestRental(@CurrentUser() user: AuthUser, @Args('input') input: RequestRentalInput) {
    return this.rentals.request(user, input);
  }

  @Query(() => RentalPageType) myRentals(@CurrentUser() user: AuthUser) {
    return this.rentals.listForCustomer(user);
  }

  @Query(() => RentalType) myRental(@CurrentUser() user: AuthUser, @Args('rentalId', { type: () => ID }) rentalId: string) {
    return this.rentals.getForCustomer(user, rentalId);
  }

  @Mutation(() => RentalType) requestRentalExtension(@CurrentUser() user: AuthUser, @Args('input') input: RequestRentalExtensionInput) {
    return this.rentals.requestExtension(user, input);
  }

  @Mutation(() => RentalType) requestEarlyRentalReturn(@CurrentUser() user: AuthUser, @Args('input') input: RentalActionInput) {
    return this.rentals.requestEarlyClosure(user, input, 'CUSTOMER');
  }

  @Mutation(() => RentalType) cancelMyRental(@CurrentUser() user: AuthUser, @Args('input') input: RentalReasonInput) {
    return this.rentals.cancel(user, input, 'CUSTOMER');
  }

  @ResolveField(() => [RentalEventType])
  events(@Parent() rental: RentalType) {
    return this.rentals.events(rental.id);
  }
}
