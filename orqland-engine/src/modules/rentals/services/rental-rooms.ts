import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { rentalBookings } from '@/infrastructure/database/schema';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';

/** rental:<id> — its customer or its workspace. */
@Injectable()
export class RentalRealtimeRooms implements OnModuleInit {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  onModuleInit() {
    this.realtime?.registerRoom('rental', async (user, id) => {
      const [r] = await this.db.select({ customerId: rentalBookings.customerId, orqspaceId: rentalBookings.orqspaceId }).from(rentalBookings).where(eq(rentalBookings.id, id));
      if (!r) return false;
      if (r.customerId === user.id) return true;
      await this.access.assertCanManage(user, r.orqspaceId);
      return true;
    });
  }
}
