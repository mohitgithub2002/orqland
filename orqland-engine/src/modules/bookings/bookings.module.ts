import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { OrdersModule } from '../orders/orders.module';
import { BookingJobs } from './jobs/booking-jobs';
import { CustomerBookingsResolver } from './resolvers/customer-bookings.resolver';
import { ServiceSessionsResolver } from './resolvers/sessions.resolver';
import { WorkspaceBookingsResolver } from './resolvers/workspace-bookings.resolver';
import { BookingLifecycleService } from './services/booking-lifecycle.service';
import { BookingQueryService } from './services/booking-query.service';
import { BookingRealtimeRooms } from './services/booking-rooms';
import { ServiceBookingsService } from './services/service-bookings.service';
import { ServiceOfferingsService } from './services/service-offerings.service';
import { ServiceSessionsService } from './services/service-sessions.service';

/**
 * Service bookings (Order lifecycle PDF "SERVICE" 1–7): appointments at the provider's or the customer's location,
 * dine-in and consulting — by slot or by request with date/time proposals — and event / workshop / online sessions.
 */
@Module({
  imports: [OrdersModule, DeliveryModule],
  providers: [
    ServiceOfferingsService,
    BookingLifecycleService,
    BookingQueryService,
    ServiceBookingsService,
    ServiceSessionsService,
    BookingJobs,
    BookingRealtimeRooms,
    WorkspaceBookingsResolver,
    CustomerBookingsResolver,
    ServiceSessionsResolver,
  ],
  exports: [BookingLifecycleService],
})
export class BookingsModule {}
