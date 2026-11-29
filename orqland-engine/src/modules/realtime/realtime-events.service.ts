import { Injectable, Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import type { Namespace } from 'socket.io';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import type { RealtimeEvent, RoomAuthorizer, RoomKind } from './realtime.types';

/**
 * Publishes realtime events to Socket.IO rooms.
 *
 * Events raised while a GraphQL/HTTP request (or a wrapped job) runs are buffered and sent only after it completes
 * successfully — i.e. after its database transaction committed — so clients never refetch stale data and nothing is
 * sent for a request that failed. Outside such a scope they are sent on the next tick.
 */
@Injectable()
export class RealtimeEventsService {
  private readonly logger = new Logger('RealtimeEvents');
  private readonly scope = new AsyncLocalStorage<RealtimeEvent[]>();
  private readonly authorizers = new Map<RoomKind, RoomAuthorizer>();
  private server: Namespace | null = null;

  attach(server: Namespace): void {
    this.server = server;
  }

  registerRoom(kind: RoomKind, authorizer: RoomAuthorizer): void {
    this.authorizers.set(kind, authorizer);
  }

  async canJoin(user: AuthUser, kind: RoomKind, id: string): Promise<boolean> {
    const authorizer = this.authorizers.get(kind);
    if (!authorizer) return false;
    try {
      return await authorizer(user, id);
    } catch {
      return false;
    }
  }

  publish(event: RealtimeEvent): void {
    const buffer = this.scope.getStore();
    if (buffer) buffer.push(event);
    else setTimeout(() => this.emit([event]), 0);
  }

  /** Runs `fn` with buffered publishing; events are emitted after it resolves and dropped if it throws. */
  async batch<T>(fn: () => Promise<T>): Promise<T> {
    if (this.scope.getStore()) return fn();
    const buffer: RealtimeEvent[] = [];
    const result = await this.scope.run(buffer, fn);
    this.emit(buffer);
    return result;
  }

  /** Used by the request interceptor. */
  runScoped<T>(buffer: RealtimeEvent[], fn: () => T): T {
    return this.scope.run(buffer, fn);
  }

  emit(events: RealtimeEvent[]): void {
    if (!this.server || !events.length) return;
    const seen = new Set<string>();
    for (const e of events) {
      const rooms = [...new Set(e.rooms)].filter(Boolean);
      if (!rooms.length) continue;
      const key = `${e.event}|${rooms.join(',')}|${JSON.stringify(e.payload)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        this.server.to(rooms).emit(e.event, { ...e.payload, at: new Date().toISOString() });
      } catch (error) {
        this.logger.warn(`Could not emit ${e.event}: ${(error as Error).message}`);
      }
    }
  }
}
