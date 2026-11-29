import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import type { RealtimeEvent } from './realtime.types';
import { RealtimeEventsService } from './realtime-events.service';

/** Buffers realtime events raised by a resolver/controller and sends them once it has completed successfully. */
@Injectable()
export class RealtimeScopeInterceptor implements NestInterceptor {
  constructor(private readonly events: RealtimeEventsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<string>() === 'ws') return next.handle();
    const buffer: RealtimeEvent[] = [];
    return new Observable((subscriber) =>
      this.events.runScoped(buffer, () =>
        next
          .handle()
          .pipe(tap({ complete: () => this.events.emit(buffer.splice(0)) }))
          .subscribe(subscriber),
      ),
    );
  }
}
