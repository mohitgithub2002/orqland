// [HOST SHIM] Exists in the main codebase — do not copy.
// On merge, add only the lines marked "Orders & Delivery" to your AppModule.
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ScheduleModule } from '@nestjs/schedule'; // Orders & Delivery
import { join } from 'path';
import appConfig from './config/app.config';
import deliveryConfig from './config/delivery.config'; // Orders & Delivery
import ordersConfig from './config/orders.config'; // Orders & Delivery
import mapsConfig from './config/maps.config'; // Orders & Delivery
import { DevSocketTokenVerifier } from './core/guards/dev-socket-token.verifier';
import { DrizzleModule } from './infrastructure/database/drizzle.module';
import { DeliveryModule } from './modules/delivery/delivery.module'; // Orders & Delivery
import { OrdersModule } from './modules/orders/orders.module'; // Orders & Delivery
import { BookingsModule } from './modules/bookings/bookings.module'; // Orders & Delivery
import { RentalsModule } from './modules/rentals/rentals.module'; // Orders & Delivery
import bookingsConfig from './config/bookings.config'; // Orders & Delivery
import { MapsModule } from './modules/maps/maps.module'; // Orders & Delivery
import { RealtimeModule } from './modules/realtime/realtime.module'; // Orders & Delivery

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [appConfig, ordersConfig, deliveryConfig, mapsConfig, bookingsConfig] }),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), 'schema.gql'),
      sortSchema: true,
      context: ({ req }: { req: unknown }) => ({ req }),
    }),
    ScheduleModule.forRoot(), // Orders & Delivery (skip if already registered)
    DrizzleModule,
    MapsModule, // Orders & Delivery
    // Orders & Delivery — your AppModule uses RealtimeModule.forRoot() (Firebase ID tokens on the socket).
    RealtimeModule.forRoot({ tokenVerifier: DevSocketTokenVerifier }),
    OrdersModule,
    DeliveryModule,
    BookingsModule, // Orders & Delivery
    RentalsModule, // Orders & Delivery
  ],
})
export class AppModule {}
