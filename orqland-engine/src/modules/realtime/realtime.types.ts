import type { AuthUser } from '@/core/decorators/current-user.decorator';

/** Rooms a client can join with `subscribe`. Every user also joins `user:<id>` on connect. */
export const ROOM_KINDS = ['orqspace', 'order', 'task', 'booking', 'session', 'rental'] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export const room = (kind: RoomKind | 'user', id: string) => `${kind}:${id}`;

/** Server → client events. Payloads carry ids and statuses only; clients refetch details over GraphQL. */
export type RealtimeEventName =
  | 'order.updated'
  | 'delivery.task.updated'
  | 'delivery.location'
  | 'booking.updated'
  | 'session.updated'
  | 'rental.updated'
  | 'notification.created';

export interface RealtimeEvent {
  event: RealtimeEventName;
  rooms: string[];
  payload: Record<string, unknown>;
}

/** Decides whether a user may join `<kind>:<id>`. Registered by the module that owns the entity. */
export type RoomAuthorizer = (user: AuthUser, id: string) => Promise<boolean>;

/** Verifies the token a client sends in the Socket.IO handshake (`auth.token` or the Authorization header). */
export interface SocketTokenVerifier {
  verify(token: string): Promise<AuthUser | null>;
}

export const SOCKET_TOKEN_VERIFIER = Symbol('SOCKET_TOKEN_VERIFIER');
