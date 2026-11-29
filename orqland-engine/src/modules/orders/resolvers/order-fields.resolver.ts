import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import type { OrderStatus } from '@/infrastructure/database/schema';
import { OrderPaymentType, OrderStageType, OrderStatusHistoryType, OrderType } from '../dto/types/order.type';
import { pickupCodeFor } from '../helpers/pickup-code';
import { orderStages } from '../helpers/order-stages';
import { isPickupFulfilment } from '../helpers/order-timing';
import { OrdersQueryService } from '../services/orders-query.service';

type GqlContext = { req: { user?: AuthUser } };

/** Detail-only fields. Parent access was already authorized by the query that returned the order. */
@Resolver(() => OrderType)
export class OrderFieldsResolver {
  constructor(private readonly query: OrdersQueryService) {}

  @ResolveField(() => [OrderStatusHistoryType])
  history(@Parent() order: OrderType) {
    return this.query.history(order.id);
  }

  /** Lifecycle stages for the order's delivery type (Order lifecycle PDF A–D) with the time each was reached. */
  @ResolveField(() => [OrderStageType])
  async stages(@Parent() order: OrderType) {
    const history = await this.query.history(order.id);
    const firstAt = (status: OrderStatus) => history.find((h) => h.toStatus === status)?.createdAt ?? null;
    return orderStages(order, firstAt);
  }

  /** Name of the fulfilling workspace (the shop the customer bought from). */
  @ResolveField(() => String)
  orqspaceName(@Parent() order: OrderType) {
    return this.query.orqspaceName(order.orqspaceId);
  }

  @ResolveField(() => [OrderPaymentType])
  payments(@Parent() order: OrderType) {
    return this.query.payments(order.id);
  }

  /** The 4-digit code the customer shows when collecting a pickup order. Customer-only, until collected. */
  @ResolveField(() => String, { nullable: true })
  pickupCode(@Parent() order: OrderType, @Context() ctx: GqlContext) {
    if (ctx.req.user?.id !== order.customerId || !isPickupFulfilment(order)) return null;
    return ['ACCEPTED', 'PREPARING', 'READY_FOR_FULFILMENT', 'AWAITING_CUSTOMER_PICKUP'].includes(order.orderStatus) ? pickupCodeFor(order.id) : null;
  }
}
