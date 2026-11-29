'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getSocket, isConnected, joinRoom, subscribeStatus, type RoomKind } from './socket';

export type RealtimeEvent = 'order.updated' | 'delivery.task.updated' | 'delivery.location' | 'booking.updated' | 'session.updated' | 'rental.updated' | 'notification.created';

/** True while the realtime socket is connected — queries poll slowly only as a fallback when it is not. */
export function useRealtimeConnected(): boolean {
  useEffect(() => void getSocket(), []);
  return useSyncExternalStore(subscribeStatus, isConnected, () => false);
}

/** Refetch interval to use: none while live updates arrive over the socket, `fallbackMs` otherwise. */
export function useFallbackInterval(fallbackMs = 30_000): number | false {
  return useRealtimeConnected() ? false : fallbackMs;
}

/** Joins `<kind>:<id>` while mounted. */
export function useRealtimeRoom(kind: RoomKind, id: string | null | undefined) {
  useEffect(() => (id ? joinRoom(kind, id) : undefined), [kind, id]);
}

export function useRealtimeEvent<T = Record<string, unknown>>(event: RealtimeEvent, handler: (payload: T) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    if (!s) return;
    const fn = (p: T) => ref.current(p);
    s.on(event, fn);
    return () => {
      s.off(event, fn);
    };
  }, [event]);
}

/** Invalidates the given query keys whenever one of `events` arrives (debounced, so a burst refetches once). */
export function useRealtimeInvalidate(events: RealtimeEvent[], keys: QueryKey[]) {
  const qc = useQueryClient();
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signature = events.join(',');
  useEffect(() => {
    const s = getSocket();
    if (!s) return;
    const fn = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => keysRef.current.forEach((k) => void qc.invalidateQueries({ queryKey: k })), 150);
    };
    for (const e of signature.split(',')) s.on(e, fn);
    return () => {
      for (const e of signature.split(',')) s.off(e, fn);
    };
  }, [signature, qc]);
}

export interface LiveLocation {
  agentUserId: string;
  taskId: string | null;
  orderId: string | null;
  taskStatus: string | null;
  lat: number;
  lng: number;
  accuracyM: number | null;
  heading: number | null;
  speedMps: number | null;
  recordedAt: string;
  etaMinutes: number | null;
}

/** Latest position per agent pushed over the socket (live map, order tracking). */
export function useLiveLocations(): Map<string, LiveLocation> {
  const [locations, setLocations] = useState<Map<string, LiveLocation>>(() => new Map());
  useRealtimeEvent<LiveLocation>('delivery.location', (p) => setLocations((prev) => new Map(prev).set(p.agentUserId, p)));
  return locations;
}
