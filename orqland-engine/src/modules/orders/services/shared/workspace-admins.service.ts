import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { isUniqueViolation } from '@/core/utils/db-executor';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqspaceAdmins, orqUsers } from '@/infrastructure/database/schema';
import type { RemoveWorkspaceAdminInput, WorkspaceAdminInput } from '../../dto/inputs/order-action.inputs';
import type { WorkspaceAdminType } from '../../dto/types/workspace.type';
import { AuditService } from './audit.service';
import { OrqspaceAccessService } from './orqspace-access.service';

const MAX_ADMINS = 20;

/** Delegated workspace administrators (orqspace_admins). The owner adds / removes them; admins can manage orders and deliveries. */
@Injectable()
export class WorkspaceAdminsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly access: OrqspaceAccessService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser, orqspaceId: string): Promise<WorkspaceAdminType[]> {
    const actor = await this.access.assertCanManage(user, orqspaceId);
    const [owner] = await this.db.select().from(orqUsers).where(eq(orqUsers.id, actor.orqspace.ownerId));
    const rows = await this.db
      .select({ admin: orqspaceAdmins, user: orqUsers })
      .from(orqspaceAdmins)
      .innerJoin(orqUsers, eq(orqUsers.id, orqspaceAdmins.userId))
      .where(and(eq(orqspaceAdmins.orqspaceId, orqspaceId), isNull(orqspaceAdmins.removedAt)))
      .orderBy(asc(orqspaceAdmins.createdAt));
    const toType = (u: typeof orqUsers.$inferSelect, role: 'OWNER' | 'ADMIN', addedAt: Date | null): WorkspaceAdminType => ({
      userId: u.id,
      orqUserId: u.orqUserId,
      displayName: u.displayName || [u.fname, u.lname].filter(Boolean).join(' ') || u.orqUserId,
      phone: u.phone,
      role,
      addedAt,
    });
    return [...(owner ? [toType(owner, 'OWNER', null)] : []), ...rows.map((r) => toType(r.user, 'ADMIN', r.admin.createdAt))];
  }

  async add(user: AuthUser, input: WorkspaceAdminInput): Promise<WorkspaceAdminType[]> {
    const actor = await this.access.assertOwner(user, input.orqspaceId);
    const [target] = await this.db.select().from(orqUsers).where(eq(orqUsers.orqUserId, input.orqUserId.trim().toUpperCase()));
    if (!target || target.accountStatus !== 'ACTIVE') throw new NotFoundException('No active Orqland user has that Orq ID');
    if (target.id === actor.orqspace.ownerId) throw new BadRequestException('The owner already manages this workspace');
    try {
      await this.db.transaction(async (tx) => {
        const live = await tx
          .select({ id: orqspaceAdmins.id })
          .from(orqspaceAdmins)
          .where(and(eq(orqspaceAdmins.orqspaceId, input.orqspaceId), isNull(orqspaceAdmins.removedAt)));
        if (live.length >= MAX_ADMINS) throw new BadRequestException(`A workspace can have up to ${MAX_ADMINS} administrators`);
        await tx.insert(orqspaceAdmins).values({ orqspaceId: input.orqspaceId, userId: target.id, addedByUserId: user.id });
        await this.audit.record(tx, { entityType: 'orqspace', entityId: input.orqspaceId, action: 'orqspace.admin_added', actorUserId: actor.userId, actorRole: actor.role, after: { userId: target.id } });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'orqspace_admins_live_uq')) throw new BadRequestException(`${target.orqUserId} is already an administrator`);
      throw error;
    }
    return this.list(user, input.orqspaceId);
  }

  async remove(user: AuthUser, input: RemoveWorkspaceAdminInput): Promise<WorkspaceAdminType[]> {
    const actor = await this.access.assertOwner(user, input.orqspaceId);
    await this.db.transaction(async (tx) => {
      const [removed] = await tx
        .update(orqspaceAdmins)
        .set({ removedAt: new Date(), removedByUserId: user.id })
        .where(and(eq(orqspaceAdmins.orqspaceId, input.orqspaceId), eq(orqspaceAdmins.userId, input.userId), isNull(orqspaceAdmins.removedAt)))
        .returning({ id: orqspaceAdmins.id });
      if (!removed) throw new NotFoundException('That person is not an administrator of this workspace');
      await this.audit.record(tx, { entityType: 'orqspace', entityId: input.orqspaceId, action: 'orqspace.admin_removed', actorUserId: actor.userId, actorRole: actor.role, before: { userId: input.userId } });
    });
    return this.list(user, input.orqspaceId);
  }
}
