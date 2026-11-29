import { Inject, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, type OnGatewayInit } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { RealtimeEventsService } from './realtime-events.service';
import { room, ROOM_KINDS, SOCKET_TOKEN_VERIFIER, type RoomKind, type SocketTokenVerifier } from './realtime.types';

export const REALTIME_NAMESPACE = '/realtime';

type SubscribeBody = { kind?: string; id?: string };

export function socketUser(socket: Socket): AuthUser | null {
  return (socket.data as { user?: AuthUser }).user ?? null;
}

/**
 * Socket.IO entry point (namespace /realtime). Authenticates the handshake before the connection is accepted,
 * joins the user's private room, and lets clients subscribe to the rooms they are allowed to see.
 */
@WebSocketGateway({ namespace: REALTIME_NAMESPACE, cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayInit {
  private readonly logger = new Logger('RealtimeGateway');

  constructor(
    private readonly events: RealtimeEventsService,
    @Inject(SOCKET_TOKEN_VERIFIER) private readonly verifier: SocketTokenVerifier,
  ) {}

  afterInit(server: Namespace): void {
    this.events.attach(server);
    server.use((socket, next) => {
      const header = socket.handshake.headers.authorization;
      const token = (socket.handshake.auth as { token?: string })?.token ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
      if (!token) return next(new Error('UNAUTHENTICATED'));
      this.verifier
        .verify(token)
        .then((user) => {
          if (!user) return next(new Error('UNAUTHENTICATED'));
          socket.data.user = user;
          void socket.join(room('user', user.id));
          next();
        })
        .catch(() => next(new Error('UNAUTHENTICATED')));
    });
    this.logger.log(`Realtime gateway ready on ${REALTIME_NAMESPACE}`);
  }

  @SubscribeMessage('subscribe')
  async subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: SubscribeBody) {
    const user = socketUser(socket);
    const kind = body?.kind as RoomKind;
    if (!user) return { ok: false, error: 'UNAUTHENTICATED' };
    if (!ROOM_KINDS.includes(kind) || typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) return { ok: false, error: 'BAD_ROOM' };
    if (!(await this.events.canJoin(user, kind, body.id))) return { ok: false, error: 'FORBIDDEN' };
    await socket.join(room(kind, body.id));
    return { ok: true, room: room(kind, body.id) };
  }

  @SubscribeMessage('unsubscribe')
  async unsubscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: SubscribeBody) {
    if (body?.kind && body.id) await socket.leave(`${body.kind}:${body.id}`);
    return { ok: true };
  }
}
