import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { deliveryTasks, orders } from '@/infrastructure/database/schema';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';

/**
 * Who may join the realtime rooms of the Orders & Delivery modules:
 * orqspace:<id> — its administrators; order:<id> — its customer or its workspace;
 * task:<id> — the assigned agent, the order's workspace, or the order's customer.
 */
@Injectable()
export class DeliveryRealtimeRooms implements OnModuleInit {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  onModuleInit() {
    if (!this.realtime) return;
    this.realtime.registerRoom('orqspace', async (user, id) => {
      await this.access.assertCanManage(user, id);
      return true;
    });
    this.realtime.registerRoom('order', async (user, id) => {
      const [order] = await this.db.select({ customerId: orders.customerId, orqspaceId: orders.orqspaceId }).from(orders).where(eq(orders.id, id));
      if (!order) return false;
      if (order.customerId === user.id) return true;
      await this.access.assertCanManage(user, order.orqspaceId);
      return true;
    });
    this.realtime.registerRoom('task', async (user, id) => {
      const [task] = await this.db
        .select({ agentUserId: deliveryTasks.agentUserId, orqspaceId: deliveryTasks.orqspaceId, customerId: orders.customerId })
        .from(deliveryTasks)
        .innerJoin(orders, eq(orders.id, deliveryTasks.orderId))
        .where(eq(deliveryTasks.id, id));
      if (!task) return false;
      if (task.agentUserId === user.id || task.customerId === user.id) return true;
      await this.access.assertCanManage(user, task.orqspaceId);
      return true;
    });
  }
}
