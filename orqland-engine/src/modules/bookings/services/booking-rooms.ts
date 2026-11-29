import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { serviceBookings, serviceSessions } from '@/infrastructure/database/schema';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';

/** booking:<id> — its customer or its workspace; session:<id> — the workspace (participants use their booking room). */
@Injectable()
export class BookingRealtimeRooms implements OnModuleInit {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  onModuleInit() {
    this.realtime?.registerRoom('booking', async (user, id) => {
      const [b] = await this.db.select({ customerId: serviceBookings.customerId, orqspaceId: serviceBookings.orqspaceId }).from(serviceBookings).where(eq(serviceBookings.id, id));
      if (!b) return false;
      if (b.customerId === user.id) return true;
      await this.access.assertCanManage(user, b.orqspaceId);
      return true;
    });
    this.realtime?.registerRoom('session', async (user, id) => {
      const [s] = await this.db.select({ orqspaceId: serviceSessions.orqspaceId }).from(serviceSessions).where(eq(serviceSessions.id, id));
      if (!s) return false;
      await this.access.assertCanManage(user, s.orqspaceId);
      return true;
    });
  }
}
