import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import type { DbExecutor } from '@/core/utils/db-executor';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqListings, orqListingVariants, rentalBookings, rentalOfferings } from '@/infrastructure/database/schema';
import { ORDERABLE_LISTING_STATUSES } from '@/modules/orders/helpers/orderable';
import { AuditService } from '@/modules/orders/services/shared/audit.service';
import { OrqspaceAccessService } from '@/modules/orders/services/shared/orqspace-access.service';
import type { RentalOfferingType, UpsertRentalOfferingInput } from '../dto/rental.dto';
import { HOLDING_RENTAL_STATUSES } from '../helpers/rental-pricing';

type ListingRow = typeof orqListings.$inferSelect;
type VariantRow = typeof orqListingVariants.$inferSelect;
export type RentalOfferingRow = typeof rentalOfferings.$inferSelect;

/** How each RENTAL listing is rented out, and stock availability over a period. */
@Injectable()
export class RentalOfferingsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly audit: AuditService,
  ) {}

  async listForWorkspace(user: AuthUser, orqspaceId: string): Promise<RentalOfferingType[]> {
    await this.access.assertCanManage(user, orqspaceId);
    const rows = await this.db
      .select({ listing: orqListings, offering: rentalOfferings })
      .from(orqListings)
      .leftJoin(rentalOfferings, eq(rentalOfferings.listingId, orqListings.id))
      .where(and(eq(orqListings.orqspaceId, orqspaceId), eq(orqListings.listingType, 'RENTAL')))
      .orderBy(asc(orqListings.title));
    return Promise.all(rows.map((r) => this.toType(r.listing, r.offering)));
  }

  async listRentable(orqspaceId: string): Promise<RentalOfferingType[]> {
    const rows = await this.db
      .select({ listing: orqListings, offering: rentalOfferings })
      .from(rentalOfferings)
      .innerJoin(orqListings, eq(orqListings.id, rentalOfferings.listingId))
      .where(and(eq(rentalOfferings.orqspaceId, orqspaceId), eq(rentalOfferings.isActive, true), eq(orqListings.isPublic, true), inArray(orqListings.status, ORDERABLE_LISTING_STATUSES)))
      .orderBy(asc(orqListings.title));
    return Promise.all(rows.map((r) => this.toType(r.listing, r.offering)));
  }

  async upsert(user: AuthUser, input: UpsertRentalOfferingInput): Promise<RentalOfferingType> {
    const listing = await this.rentalListing(input.listingId);
    const actor = await this.access.assertCanManage(user, listing.orqspaceId);
    if (input.minUnits && input.maxUnits && input.maxUnits < input.minUnits) throw new BadRequestException('The maximum must be at least the minimum');
    const { listingId: _ignored, ...rest } = input;
    const defined = Object.fromEntries(Object.entries({ ...rest, updatedByUserId: user.id }).filter(([, v]) => v !== undefined));
    await this.db.transaction(async (tx) => {
      await tx
        .insert(rentalOfferings)
        .values({ listingId: listing.id, orqspaceId: listing.orqspaceId, ...defined })
        .onConflictDoUpdate({ target: rentalOfferings.listingId, set: { ...defined, updatedAt: new Date() } });
      await this.audit.record(tx, { entityType: 'listing', entityId: listing.id, action: 'rental.offering_saved', actorUserId: actor.userId, actorRole: actor.role, after: defined });
    });
    return this.toType(listing, await this.offering(listing.id));
  }

  async rentalListing(listingId: string): Promise<ListingRow> {
    const [listing] = await this.db.select().from(orqListings).where(eq(orqListings.id, listingId));
    if (!listing) throw new NotFoundException('Rental item not found');
    if (listing.listingType !== 'RENTAL') throw new BadRequestException(`${listing.listingType} listings cannot be rented`);
    return listing;
  }

  async offering(listingId: string): Promise<RentalOfferingRow | null> {
    const [row] = await this.db.select().from(rentalOfferings).where(eq(rentalOfferings.listingId, listingId));
    return row ?? null;
  }

  async variantFor(listing: ListingRow, variantId?: string): Promise<VariantRow> {
    const variants = await this.db.select().from(orqListingVariants).where(eq(orqListingVariants.listingId, listing.id)).orderBy(asc(orqListingVariants.totalPrice));
    const v = variantId ? variants.find((x) => x.id === variantId) : variants.find((x) => x.variantStatus === 'ACTIVE');
    if (!v) throw new BadRequestException(listing.hasVariants && !variantId ? 'Choose an option' : 'This item has no rentable stock');
    if (v.variantStatus !== 'ACTIVE') throw new BadRequestException('This option is currently unavailable');
    return v;
  }

  /** Items of the variant free for the whole period (null = unlimited). Lock the variant row first when reserving. */
  async available(exec: DbExecutor, variant: VariantRow, startAt: Date, endAt: Date, excludeRentalId?: string): Promise<number | null> {
    if (variant.inventoryMode === 'NO_LIMIT') return null;
    const capacity = variant.totalCapacity ?? 1;
    const [{ used }] = await exec
      .select({ used: sql<number>`coalesce(sum(${rentalBookings.quantity}), 0)::int` })
      .from(rentalBookings)
      .where(
        and(
          eq(rentalBookings.variantId, variant.id),
          inArray(rentalBookings.status, HOLDING_RENTAL_STATUSES),
          sql`${rentalBookings.startAt} < ${endAt} AND ${rentalBookings.endAt} > ${startAt}`,
          excludeRentalId ? sql`${rentalBookings.id} <> ${excludeRentalId}` : undefined,
        ),
      );
    return Math.max(0, capacity - used);
  }

  private async toType(listing: ListingRow, o: RentalOfferingRow | null): Promise<RentalOfferingType> {
    const variant = await this.variantFor(listing).catch(() => null);
    return {
      listingId: listing.id,
      orqspaceId: listing.orqspaceId,
      title: listing.title,
      imageUrl: listing.images?.[0] ?? null,
      rate: variant?.totalPrice ?? listing.totalPrice,
      rateUnit: o?.rateUnit ?? 'DAY',
      depositAmount: o?.depositAmount ?? '0.00',
      minUnits: o?.minUnits ?? 1,
      maxUnits: o?.maxUnits ?? 30,
      allowInstant: o?.allowInstant ?? true,
      allowScheduled: o?.allowScheduled ?? true,
      offersDelivery: o?.offersDelivery ?? true,
      offersPickupReturn: o?.offersPickupReturn ?? true,
      lateFeePerUnit: o?.lateFeePerUnit ?? '0.00',
      isActive: o?.isActive ?? false,
      configured: !!o,
      stock: variant ? (variant.inventoryMode === 'NO_LIMIT' ? null : (variant.totalCapacity ?? 1)) : null,
    };
  }
}
