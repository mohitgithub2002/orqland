import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { ordersConfig } from '@/config/orders.config';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { listingPreparationTimes, orderItems, orqspaceDeliverySettings, type FulfilmentEstimate } from '@/infrastructure/database/schema';
import type { DbExecutor } from '@/core/utils/db-executor';
import { toLatLng } from '@/modules/maps/geo';
import { RouteEstimatorService } from '@/modules/maps/route-estimator.service';
import { isPickupFulfilment } from '../../helpers/order-timing';
import type { OrderRow } from './order-lifecycle.service';

export interface WorkspaceTimingSettings {
  timezone: string;
  pickupLat: string | null;
  pickupLng: string | null;
  defaultPreparationMinutes: number | null;
  assignmentBufferMinutes: number;
  handoverBufferMinutes: number;
  roadDistanceFactor: number;
}

/**
 * Preparation defaults and the total fulfilment time of an order (Order lifecycle PDF §2–§3):
 * preparation + delivery-agent assignment + collection / handover + estimated travel (Mapbox),
 * with the delivery part excluded for pickup orders.
 */
@Injectable()
export class OrderTimingService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly routes: RouteEstimatorService,
  ) {}

  async settings(orqspaceId: string, exec: DbExecutor = this.db): Promise<WorkspaceTimingSettings> {
    return (await this.settingsFor([orqspaceId], exec)).get(orqspaceId)!;
  }

  async settingsFor(orqspaceIds: string[], exec: DbExecutor = this.db): Promise<Map<string, WorkspaceTimingSettings>> {
    const ids = [...new Set(orqspaceIds)];
    const rows = ids.length ? await exec.select().from(orqspaceDeliverySettings).where(inArray(orqspaceDeliverySettings.orqspaceId, ids)) : [];
    const byId = new Map(rows.map((r) => [r.orqspaceId, r]));
    return new Map(
      ids.map((id) => {
        const r = byId.get(id);
        return [
          id,
          {
            timezone: r?.timezone ?? ordersConfig.defaultTimezone,
            pickupLat: r?.pickupLat ?? null,
            pickupLng: r?.pickupLng ?? null,
            defaultPreparationMinutes: r?.defaultPreparationMinutes ?? null,
            assignmentBufferMinutes: r?.assignmentBufferMinutes ?? ordersConfig.assignmentBufferMinutes,
            handoverBufferMinutes: r?.handoverBufferMinutes ?? ordersConfig.handoverBufferMinutes,
            roadDistanceFactor: r ? Number(r.roadDistanceFactor) : 1.3,
          },
        ];
      }),
    );
  }

  /** The longest per-product preparation time in each order, else the workspace default, else ORDER_DEFAULT_PREPARATION_MINUTES. */
  async suggestedPreparationMinutes(orders: Pick<OrderRow, 'id' | 'orqspaceId'>[], exec: DbExecutor = this.db): Promise<Map<string, number>> {
    if (!orders.length) return new Map();
    const rows = await exec
      .select({ orderId: orderItems.orderId, minutes: listingPreparationTimes.preparationMinutes })
      .from(orderItems)
      .innerJoin(listingPreparationTimes, eq(listingPreparationTimes.listingId, orderItems.listingId))
      .where(
        inArray(
          orderItems.orderId,
          orders.map((o) => o.id),
        ),
      );
    const perOrder = new Map<string, number>();
    for (const r of rows) perOrder.set(r.orderId, Math.max(perOrder.get(r.orderId) ?? 0, r.minutes));
    const settings = await this.settingsFor(
      orders.map((o) => o.orqspaceId),
      exec,
    );
    return new Map(orders.map((o) => [o.id, perOrder.get(o.id) ?? settings.get(o.orqspaceId)?.defaultPreparationMinutes ?? ordersConfig.defaultPreparationMinutes]));
  }

  async estimate(order: OrderRow, preparationMinutes: number, exec: DbExecutor = this.db): Promise<FulfilmentEstimate> {
    if (isPickupFulfilment(order)) {
      return { preparationMinutes, assignmentMinutes: 0, handoverMinutes: 0, travelMinutes: 0, distanceKm: null, routeSource: 'NONE', totalMinutes: preparationMinutes };
    }
    const s = await this.settings(order.orqspaceId, exec);
    const from = toLatLng(s.pickupLat, s.pickupLng);
    const to = toLatLng(order.deliveryAddressSnapshot?.latitude, order.deliveryAddressSnapshot?.longitude);
    const route = from && to ? await this.routes.estimate(from, to, { roadFactor: s.roadDistanceFactor }) : null;
    const travelMinutes = route?.durationMinutes ?? ordersConfig.defaultTravelMinutes;
    return {
      preparationMinutes,
      assignmentMinutes: s.assignmentBufferMinutes,
      handoverMinutes: s.handoverBufferMinutes,
      travelMinutes,
      distanceKm: route?.distanceKm ?? null,
      routeSource: route?.source ?? 'ESTIMATE',
      totalMinutes: preparationMinutes + s.assignmentBufferMinutes + s.handoverBufferMinutes + travelMinutes,
    };
  }

  /** Columns written when preparation starts: the timer and the promise the order is measured against. */
  async startPreparationPatch(order: OrderRow, minutes: number | undefined, exec: DbExecutor = this.db, now = new Date()): Promise<Partial<OrderRow>> {
    const m = minutes ?? (await this.suggestedPreparationMinutes([order], exec)).get(order.id)!;
    const estimate = await this.estimate(order, m, exec);
    return {
      preparationMinutes: m,
      preparationDueAt: new Date(now.getTime() + m * 60_000),
      fulfilmentEstimate: estimate,
      // Scheduled orders are promised for their scheduled time; ASAP orders for now + the total fulfilment time.
      expectedCompletionAt: order.scheduledFor ?? new Date(now.getTime() + estimate.totalMinutes * 60_000),
    };
  }
}
