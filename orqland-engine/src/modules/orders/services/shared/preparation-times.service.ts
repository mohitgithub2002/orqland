import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { ordersConfig } from '@/config/orders.config';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { listingPreparationTimes, orqListings } from '@/infrastructure/database/schema';
import type { SetPreparationTimeInput } from '../../dto/inputs/order-action.inputs';
import type { ProductPreparationTimeType } from '../../dto/types/workspace.type';
import { ORDERABLE_LISTING_TYPES } from '../../helpers/orderable';
import { OrderTimingService } from '../lifecycle/order-timing.service';
import { AuditService } from './audit.service';
import { OrqspaceAccessService } from './orqspace-access.service';

/** Per-product default preparation times ("configurable default preparation time for every product"). */
@Injectable()
export class PreparationTimesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly audit: AuditService,
    private readonly timing: OrderTimingService,
  ) {}

  async list(user: AuthUser, orqspaceId: string): Promise<ProductPreparationTimeType[]> {
    await this.access.assertCanManage(user, orqspaceId);
    const settings = await this.timing.settings(orqspaceId);
    const fallback = settings.defaultPreparationMinutes ?? ordersConfig.defaultPreparationMinutes;
    const rows = await this.db
      .select({ id: orqListings.id, title: orqListings.title, image: orqListings.images, minutes: listingPreparationTimes.preparationMinutes })
      .from(orqListings)
      .leftJoin(listingPreparationTimes, eq(listingPreparationTimes.listingId, orqListings.id))
      .where(and(eq(orqListings.orqspaceId, orqspaceId), inArray(orqListings.listingType, [...ORDERABLE_LISTING_TYPES])))
      .orderBy(asc(orqListings.title))
      .limit(500);
    return rows.map((r) => ({
      listingId: r.id,
      title: r.title,
      imageUrl: r.image?.[0] ?? null,
      preparationMinutes: r.minutes,
      effectiveMinutes: r.minutes ?? fallback,
    }));
  }

  async set(user: AuthUser, input: SetPreparationTimeInput): Promise<ProductPreparationTimeType[]> {
    const actor = await this.access.assertCanManage(user, input.orqspaceId);
    const [listing] = await this.db.select({ orqspaceId: orqListings.orqspaceId }).from(orqListings).where(eq(orqListings.id, input.listingId));
    if (!listing || listing.orqspaceId !== input.orqspaceId) throw new BadRequestException('That product is not in this workspace');
    await this.db.transaction(async (tx) => {
      if (input.preparationMinutes === null || input.preparationMinutes === undefined) {
        await tx.delete(listingPreparationTimes).where(eq(listingPreparationTimes.listingId, input.listingId));
      } else {
        await tx
          .insert(listingPreparationTimes)
          .values({ listingId: input.listingId, orqspaceId: input.orqspaceId, preparationMinutes: input.preparationMinutes, updatedByUserId: user.id })
          .onConflictDoUpdate({
            target: listingPreparationTimes.listingId,
            set: { preparationMinutes: input.preparationMinutes, updatedByUserId: user.id, updatedAt: new Date() },
          });
      }
      await this.audit.record(tx, {
        entityType: 'listing',
        entityId: input.listingId,
        action: 'listing.preparation_time_set',
        actorUserId: actor.userId,
        actorRole: actor.role,
        after: { preparationMinutes: input.preparationMinutes ?? null },
      });
    });
    return this.list(user, input.orqspaceId);
  }
}
