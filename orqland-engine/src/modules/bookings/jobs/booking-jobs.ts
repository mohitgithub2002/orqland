import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { and, inArray, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { serviceBookings } from '@/infrastructure/database/schema';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { BookingLifecycleService } from '../services/booking-lifecycle.service';
import { ServiceSessionsService } from '../services/service-sessions.service';

/** Expires unanswered booking requests and runs the session reminders / meeting-link rules. */
@Injectable()
export class BookingJobs {
  private readonly logger = new Logger('BookingJobs');

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly lifecycle: BookingLifecycleService,
    private readonly sessions: ServiceSessionsService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  /** A request or proposal nobody answered before its time expires (and frees its slot). */
  @Interval('booking-expiry', 60_000)
  async expireUnanswered(): Promise<number> {
    const run = async () => {
      const due = await this.db
        .select()
        .from(serviceBookings)
        .where(and(inArray(serviceBookings.status, ['PENDING', 'TIME_PROPOSED']), sql`coalesce(${serviceBookings.scheduledStart}, ${serviceBookings.requestedStart}) < now()`))
        .limit(100);
      let expired = 0;
      for (const b of due) {
        try {
          const updated = await this.lifecycle.transition({ bookingId: b.id, to: 'EXPIRED', from: ['PENDING', 'TIME_PROPOSED'], actor: { userId: null, role: 'SYSTEM' }, reason: 'Not confirmed before the requested time' });
          await this.lifecycle.notifyCustomer(updated, `${b.title} was not confirmed`, 'The booking expired before the provider confirmed it.');
          expired++;
        } catch (error) {
          this.logger.debug(`Expiry of ${b.id} skipped: ${(error as Error).message}`);
        }
      }
      return expired;
    };
    return this.realtime ? this.realtime.batch(run) : run();
  }

  @Interval('session-lead-work', 60_000)
  async sessionLeadWork(): Promise<number> {
    return this.realtime ? this.realtime.batch(() => this.sessions.leadWork()) : this.sessions.leadWork();
  }
}
