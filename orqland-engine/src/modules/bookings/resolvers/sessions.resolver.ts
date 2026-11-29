import { UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentUser, type AuthUser } from '@/core/decorators/current-user.decorator';
import { GqlAuthGuard } from '@/core/guards/gql-auth.guard';
import { CreateServiceSessionInput, SessionActionInput, SessionMeetingLinkInput, SessionReasonInput } from '../dto/inputs/booking.inputs';
import { ServiceBookingType, ServiceSessionType } from '../dto/types/booking.type';
import { ServiceSessionsService } from '../services/service-sessions.service';

/** Events, workshops and online sessions (workspace side). */
@Resolver(() => ServiceSessionType)
@UseGuards(GqlAuthGuard)
export class ServiceSessionsResolver {
  constructor(private readonly sessions: ServiceSessionsService) {}

  @Query(() => [ServiceSessionType])
  orqspaceServiceSessions(
    @CurrentUser() user: AuthUser,
    @Args('orqspaceId', { type: () => ID }) orqspaceId: string,
    @Args('includePast', { defaultValue: false }) includePast: boolean,
  ) {
    return this.sessions.listForWorkspace(user, orqspaceId, includePast);
  }

  @Query(() => ServiceSessionType)
  orqspaceServiceSession(@CurrentUser() user: AuthUser, @Args('sessionId', { type: () => ID }) sessionId: string) {
    return this.sessions.getForWorkspace(user, sessionId);
  }

  @Mutation(() => ServiceSessionType)
  createServiceSession(@CurrentUser() user: AuthUser, @Args('input') input: CreateServiceSessionInput) {
    return this.sessions.create(user, input);
  }

  @Mutation(() => ServiceSessionType)
  publishServiceSession(@CurrentUser() user: AuthUser, @Args('input') input: SessionActionInput) {
    return this.sessions.publish(user, input);
  }

  @Mutation(() => ServiceSessionType)
  startSessionPreparation(@CurrentUser() user: AuthUser, @Args('input') input: SessionActionInput) {
    return this.sessions.startPreparation(user, input);
  }

  @Mutation(() => ServiceSessionType)
  setSessionMeetingLink(@CurrentUser() user: AuthUser, @Args('input') input: SessionMeetingLinkInput) {
    return this.sessions.setMeetingLink(user, input);
  }

  @Mutation(() => ServiceSessionType)
  sendSessionReminders(@CurrentUser() user: AuthUser, @Args('input') input: SessionActionInput) {
    return this.sessions.sendReminders(user, input);
  }

  @Mutation(() => ServiceSessionType)
  startServiceSession(@CurrentUser() user: AuthUser, @Args('input') input: SessionActionInput) {
    return this.sessions.start(user, input);
  }

  @Mutation(() => ServiceSessionType)
  completeServiceSession(@CurrentUser() user: AuthUser, @Args('input') input: SessionActionInput) {
    return this.sessions.complete(user, input);
  }

  @Mutation(() => ServiceSessionType)
  cancelServiceSession(@CurrentUser() user: AuthUser, @Args('input') input: SessionReasonInput) {
    return this.sessions.cancel(user, input);
  }

  /** Participants (parent access was authorized by the query that returned the session). */
  @ResolveField(() => [ServiceBookingType])
  participants(@Parent() session: ServiceSessionType) {
    return this.sessions.participants(session.id);
  }
}
