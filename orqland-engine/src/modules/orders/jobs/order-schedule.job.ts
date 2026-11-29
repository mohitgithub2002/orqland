import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { and, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { ordersConfig } from '@/config/orders.config';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orders } from '@/infrastructure/database/schema';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { OrderLifecycleService } from '../services/lifecycle/order-lifecycle.service';

/**
 * Scheduled orders (PDF "Additional system requirements" §1): they are listed under Upcoming and move to
 * New (not yet accepted) or Processing (accepted, waiting for Start Preparation) exactly
 * ORDER_SCHEDULE_LEAD_MINUTES before the scheduled time. The queues already follow the clock; this job records
 * the moment (schedule_window_opened_at), tells the workspace and refreshes open dashboards.
 */
@Injectable()
export class OrderScheduleJob {
  private readonly logger = new Logger('OrderScheduleJob');

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly lifecycle: OrderLifecycleService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  @Interval('order-schedule-window', 30_000)
  async run(): Promise<number> {
    const run = async () => {
      const opened = await this.db
        .update(orders)
        .set({ scheduleWindowOpenedAt: sql`now()` })
        .where(
          and(
            isNotNull(orders.scheduledFor),
            isNull(orders.scheduleWindowOpenedAt),
            inArray(orders.orderStatus, ['PLACED', 'ACCEPTED']),
            sql`${orders.scheduledFor} <= now() + make_interval(mins => ${ordersConfig.scheduleLeadMinutes})`,
          ),
        )
        .returning();
      for (const order of opened) {
        this.lifecycle.publishChanged(order);
        const when = order.scheduledFor!.toISOString();
        await this.lifecycle.notice({
          orqspaceId: order.orqspaceId,
          orderId: order.id,
          audience: 'WORKSPACE',
          type: 'ORDER_SCHEDULE_DUE',
          title: order.orderStatus === 'PLACED' ? `Scheduled order ${order.orderNumber} needs accepting` : `Start preparing ${order.orderNumber}`,
          body: `${order.requestedFulfilment === 'PICKUP' ? 'Pickup' : 'Delivery'} is scheduled for ${when}`,
        });
      }
      if (opened.length) this.logger.log(`${opened.length} scheduled order(s) moved out of Upcoming`);
      return opened.length;
    };
    return this.realtime ? this.realtime.batch(run) : run();
  }
}
