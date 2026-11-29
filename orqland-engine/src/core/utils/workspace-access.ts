import { and, eq, isNull } from 'drizzle-orm';
import { orqspaceAdmins, orqspaces } from '@/infrastructure/database/schema';
import type { DbExecutor } from './db-executor';

/**
 * The single workspace-administration check for the Orders & Delivery modules (architecture review §2.3, Q-15).
 * Every workspace admin operation goes through this helper (via OrqspaceAccessService).
 *
 * A user administers a workspace when they own it (orqspaces.owner_id) or hold a live delegation in
 * orqspace_admins (added by the owner, not removed).
 */
export async function assertWorkspaceAccess(orqspaceId: string, userId: string, db: DbExecutor): Promise<boolean> {
  const [space] = await db.select({ ownerId: orqspaces.ownerId }).from(orqspaces).where(eq(orqspaces.id, orqspaceId)).limit(1);
  if (!space) return false;
  if (space.ownerId === userId) return true;
  const [admin] = await db
    .select({ id: orqspaceAdmins.id })
    .from(orqspaceAdmins)
    .where(and(eq(orqspaceAdmins.orqspaceId, orqspaceId), eq(orqspaceAdmins.userId, userId), isNull(orqspaceAdmins.removedAt)))
    .limit(1);
  return !!admin;
}

/** Everyone who administers the workspace (owner first), e.g. to notify them. */
export async function workspaceAdministratorIds(orqspaceId: string, db: DbExecutor): Promise<string[]> {
  const [space] = await db.select({ ownerId: orqspaces.ownerId }).from(orqspaces).where(eq(orqspaces.id, orqspaceId));
  if (!space) return [];
  const admins = await db
    .select({ userId: orqspaceAdmins.userId })
    .from(orqspaceAdmins)
    .where(and(eq(orqspaceAdmins.orqspaceId, orqspaceId), isNull(orqspaceAdmins.removedAt)));
  return [...new Set([space.ownerId, ...admins.map((a) => a.userId)])];
}
