import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { OrdersModule } from '../orders/orders.module';
import { RentalJobs } from './jobs/rental-jobs';
import { RentalsResolver } from './resolvers/rentals.resolver';
import { RentalOfferingsService } from './services/rental-offerings.service';
import { RentalRealtimeRooms } from './services/rental-rooms';
import { RentalsService } from './services/rentals.service';

/** Rentals (Order lifecycle PDF "RENTAL — Seller workflow"). */
@Module({
  imports: [OrdersModule, DeliveryModule],
  providers: [RentalOfferingsService, RentalsService, RentalJobs, RentalRealtimeRooms, RentalsResolver],
})
export class RentalsModule {}
