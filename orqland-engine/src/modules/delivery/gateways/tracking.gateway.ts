import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Socket } from 'socket.io';
import { REALTIME_NAMESPACE, socketUser } from '@/modules/realtime/realtime.gateway';
import { RealtimeEventsService } from '@/modules/realtime/realtime-events.service';
import { LocationPingInput } from '../dto/inputs/task.inputs';
import { TrackingService } from '../services/tracking/tracking.service';

/**
 * Agent GPS over the realtime socket (Orqland Run). Same rules as the `recordMyLocation` mutation — purpose-limited,
 * rate-limited, accuracy-checked — but without an HTTP round trip per fix; accepted fixes are broadcast to the
 * workspace, the task room and (while on the way) the customer's order view.
 */
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class TrackingGateway {
  private readonly logger = new Logger('TrackingGateway');

  constructor(
    private readonly tracking: TrackingService,
    private readonly realtime: RealtimeEventsService,
  ) {}

  @SubscribeMessage('location:update')
  async locationUpdate(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const user = socketUser(socket);
    if (!user) return { accepted: false, trackingActive: false, reason: 'UNAUTHENTICATED' };
    const raw = (body ?? {}) as Record<string, unknown>;
    // GraphQL converts the DateTime scalar; over the socket the timestamp arrives as an ISO string or epoch ms.
    const recordedAt = typeof raw.recordedAt === 'string' || typeof raw.recordedAt === 'number' ? new Date(raw.recordedAt) : raw.recordedAt;
    const input = plainToInstance(LocationPingInput, { ...raw, recordedAt });
    const errors = await validate(input, { whitelist: true });
    if (errors.length) return { accepted: false, trackingActive: true, reason: 'Invalid location' };
    try {
      return await this.realtime.batch(() => this.tracking.recordPing(user, input));
    } catch (error) {
      this.logger.debug(`Location rejected for ${user.id}: ${(error as Error).message}`);
      return { accepted: false, trackingActive: true, reason: (error as Error).message };
    }
  }
}
