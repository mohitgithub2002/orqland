import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, lt, or, isNull } from 'drizzle-orm';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { deliveryAgentProfiles, deliveryLocationPings } from '@/infrastructure/database/schema';
import { deliveryConfig } from '@/config/delivery.config';
import type { AvailabilityLocationInput } from '../../dto/inputs/task.inputs';

type LocationFix = { lat: number; lng: number; accuracyM?: number; speedMps?: number; heading?: number; recordedAt: Date };
import type { DbExecutor } from '@/core/utils/db-executor';
import type { AgentAvailabilityChoice } from '../../dto/enums/delivery.enums';
import { assessAgentKyc } from '../../helpers/agent-eligibility';
import { AgentDirectoryService } from './agent-directory.service';

/**
 * OFFLINE / ONLINE are chosen by the agent; BUSY is derived from active load vs. max_concurrent_tasks.
 * Going OFFLINE never cancels accepted deliveries — it only stops new offers.
 *
 * Location enforcement (product feedback, Nov 2026): an agent must have GPS on to go active. Going ONLINE requires
 * a fresh, accurate fix from the device; agents whose location stops updating are set offline by DeliveryJobs.
 */
@Injectable()
export class AgentAvailabilityService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly directory: AgentDirectoryService,
  ) {}

  async setAvailability(user: AuthUser, choice: AgentAvailabilityChoice, location?: AvailabilityLocationInput) {
    const usable = choice === 'ONLINE' ? usableFix(location) : null;
    return this.db.transaction(async (tx) => {
      const [profile] = await tx
        .select()
        .from(deliveryAgentProfiles)
        .where(eq(deliveryAgentProfiles.userId, user.id))
        .for('update');
      if (!profile) throw new NotFoundException('You are not registered as a delivery agent');

      if (choice === 'ONLINE') {
        const kyc = assessAgentKyc(profile);
        if (!kyc.valid) throw new BadRequestException(`You cannot go online: ${kyc.reasons.join('; ')}`);
      }
      let next: typeof profile.availability = choice;
      if (choice === 'ONLINE') {
        const load = (await this.directory.activeTaskCounts([user.id], tx)).get(user.id) ?? 0;
        if (load >= profile.maxConcurrentTasks) next = 'BUSY';
      }
      const fix = usable;
      if (fix) {
        await tx.insert(deliveryLocationPings).values({
          agentUserId: user.id,
          lat: fix.lat.toFixed(6),
          lng: fix.lng.toFixed(6),
          accuracyM: fix.accuracyM ?? null,
          speedMps: fix.speedMps ?? null,
          heading: fix.heading ?? null,
          recordedAt: new Date(fix.recordedAt),
        });
      }
      const [updated] = await tx
        .update(deliveryAgentProfiles)
        .set({
          availability: next,
          lastAvailabilityChangeAt: new Date(),
          ...(fix ? { lastLat: fix.lat.toFixed(6), lastLng: fix.lng.toFixed(6), lastLocationAt: new Date(fix.recordedAt) } : {}),
        })
        .where(eq(deliveryAgentProfiles.userId, user.id))
        .returning();
      return updated;
    });
  }

  /**
   * Agents who are ONLINE without a delivery but whose location stopped updating (GPS switched off, app closed)
   * are set OFFLINE so no offers are sent to someone who cannot be tracked. Returns the affected agents.
   */
  async offlineAgentsWithoutLocation(exec: DbExecutor = this.db): Promise<string[]> {
    const cutoff = new Date(Date.now() - deliveryConfig.gpsOfflineAfterMinutes * 60_000);
    const rows = await exec
      .update(deliveryAgentProfiles)
      .set({ availability: 'OFFLINE', lastAvailabilityChangeAt: new Date() })
      .where(
        and(
          inArray(deliveryAgentProfiles.availability, ['ONLINE']),
          or(isNull(deliveryAgentProfiles.lastLocationAt), lt(deliveryAgentProfiles.lastLocationAt, cutoff)),
        ),
      )
      .returning({ userId: deliveryAgentProfiles.userId });
    return rows.map((r) => r.userId);
  }

  /** Recomputes ONLINE ⇄ BUSY after an agent's load changes. OFFLINE agents stay OFFLINE. */
  async refreshBusy(exec: DbExecutor, agentUserId: string): Promise<void> {
    const [profile] = await exec
      .select({ availability: deliveryAgentProfiles.availability, max: deliveryAgentProfiles.maxConcurrentTasks })
      .from(deliveryAgentProfiles)
      .where(eq(deliveryAgentProfiles.userId, agentUserId));
    if (!profile || profile.availability === 'OFFLINE') return;
    const load = (await this.directory.activeTaskCounts([agentUserId], exec)).get(agentUserId) ?? 0;
    const next = load >= profile.max ? 'BUSY' : 'ONLINE';
    if (next !== profile.availability) {
      await exec
        .update(deliveryAgentProfiles)
        .set({ availability: next, lastAvailabilityChangeAt: new Date() })
        .where(eq(deliveryAgentProfiles.userId, agentUserId));
    }
  }
}

/** Going online needs location on: a fix from the last two minutes, accurate enough to track deliveries. */
function usableFix(location: AvailabilityLocationInput | undefined): LocationFix {
  if (!location || location.lat === undefined || location.lng === undefined || !location.recordedAt) {
    throw new BadRequestException({ code: 'LOCATION_REQUIRED', message: 'Turn on location (GPS) to go online. Orqland Run shares your position only while you are online or delivering.' });
  }
  const age = Date.now() - new Date(location.recordedAt).getTime();
  if (age > 2 * 60_000 || age < -60_000) throw new BadRequestException({ code: 'LOCATION_STALE', message: 'Your location is out of date. Make sure GPS is on and try again.' });
  if (location.accuracyM !== undefined && location.accuracyM > deliveryConfig.maxPingAccuracyMeters * 5) {
    throw new BadRequestException({ code: 'LOCATION_INACCURATE', message: 'Your location is not precise enough. Turn on high-accuracy GPS and try again.' });
  }
  return { ...location, lat: location.lat, lng: location.lng, recordedAt: new Date(location.recordedAt) };
}
