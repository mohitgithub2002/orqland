import { Global, Module } from '@nestjs/common';
import { RouteEstimatorService } from './route-estimator.service';

/** Mapbox routing shared by Orders, Delivery, Bookings and Rentals (one cache per process). */
@Global()
@Module({
  providers: [RouteEstimatorService],
  exports: [RouteEstimatorService],
})
export class MapsModule {}
