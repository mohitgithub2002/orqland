'use client';

import { io, type Socket } from 'socket.io-client';
import { ENGINE_ORIGIN, getAuthorizationHeader } from '@/lib/authToken';

export type RoomKind = 'orqspace' | 'order' | 'task' | 'booking' | 'session' | 'rental';

let socket: Socket | null = null;
const listeners = new Set<() => void>();
/** Rooms joined by mounted components, with a reference count (re-joined after every reconnect). */
const rooms = new Map<string, { kind: RoomKind; id: string; count: number }>();

function notify() {
  listeners.forEach((l) => l());
}

/**
 * One Socket.IO connection per browser tab to the engine's /realtime namespace. It authenticates with the same token as
 * GraphQL (re-read on every reconnect) and re-joins the rooms the page needs after a reconnect.
 */
export function getSocket(): Socket | null {
  if (typeof window === 'undefined') return null;
  if (socket) return socket;
  socket = io(`${ENGINE_ORIGIN}/realtime`, {
    transports: ['websocket', 'polling'],
    auth: (cb) => {
      void getAuthorizationHeader().then((h) => cb({ token: h.replace(/^Bearer\s+/i, '') }));
    },
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 10_000,
  });
  socket.on('connect', () => {
    for (const r of rooms.values()) socket?.emit('subscribe', { kind: r.kind, id: r.id });
    notify();
  });
  socket.on('disconnect', notify);
  socket.on('connect_error', notify);
  return socket;
}

export function isConnected(): boolean {
  return !!socket?.connected;
}

export function subscribeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function joinRoom(kind: RoomKind, id: string): () => void {
  const key = `${kind}:${id}`;
  const s = getSocket();
  const existing = rooms.get(key);
  if (existing) existing.count++;
  else {
    rooms.set(key, { kind, id, count: 1 });
    if (s?.connected) s.emit('subscribe', { kind, id });
  }
  return () => {
    const r = rooms.get(key);
    if (!r) return;
    r.count--;
    if (r.count <= 0) {
      rooms.delete(key);
      if (socket?.connected) socket.emit('unsubscribe', { kind, id });
    }
  };
}

/** Reconnects with the current user's token (e.g. after switching users). */
export function resetSocket() {
  socket?.disconnect();
  socket = null;
  getSocket();
}
