import { Injectable, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { RentalsService } from '../services/rentals.service';

/** "Automatic status: if the return deadline passes without return confirmation, show OVERDUE" — and tell both sides once. */
@Injectable()
export class RentalJobs {
  constructor(
    private readonly rentals: RentalsService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  @Interval('rental-overdue', 60_000)
  notifyOverdue(): Promise<number> {
    return this.realtime ? this.realtime.batch(() => this.rentals.notifyOverdue()) : this.rentals.notifyOverdue();
  }
}
