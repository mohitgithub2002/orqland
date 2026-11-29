'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFallbackInterval } from '@/features/dashboard/common/realtime/useRealtime';
import { graphqlClient } from '@/lib/graphqlClient';
import * as Q from '../graphql/bookings.graphql';
import type { Booking, BookingQueue, BookingSummary, ServiceOffering, ServiceSession, ServiceSlot } from '../types/booking.types';

export const bookingKeys = { all: ['bookings'] as const };
const req = async <T>(doc: string, key: string, variables: Record<string, unknown> = {}) => (await graphqlClient.request<Record<string, T>>(doc, variables))[key];

export function useOrqspaceBookings(orqspaceId: string | null, queue: BookingQueue, page = 1, pageSize = 12) {
  return useQuery({
    queryKey: ['bookings', 'list', orqspaceId, queue, page, pageSize],
    queryFn: () => req<{ items: Booking[]; total: number }>(Q.ORQSPACE_BOOKINGS, 'orqspaceBookings', { filter: { orqspaceId, queue, page, pageSize } }),
    enabled: !!orqspaceId,
    placeholderData: keepPreviousData,
    refetchInterval: useFallbackInterval(30_000),
  });
}

export const useBookingSummary = (orqspaceId: string | null) =>
  useQuery({ queryKey: ['bookings', 'summary', orqspaceId], queryFn: () => req<BookingSummary>(Q.BOOKING_SUMMARY, 'orqspaceBookingSummary', { orqspaceId }), enabled: !!orqspaceId, refetchInterval: useFallbackInterval(60_000) });

export const useServiceOfferings = (orqspaceId: string | null) =>
  useQuery({ queryKey: ['bookings', 'offerings', orqspaceId], queryFn: () => req<ServiceOffering[]>(Q.SERVICE_OFFERINGS, 'orqspaceServiceOfferings', { orqspaceId }), enabled: !!orqspaceId });

export const useServiceSessions = (orqspaceId: string | null) =>
  useQuery({ queryKey: ['bookings', 'sessions', orqspaceId], queryFn: () => req<ServiceSession[]>(Q.SESSIONS, 'orqspaceServiceSessions', { orqspaceId }), enabled: !!orqspaceId, refetchInterval: useFallbackInterval(60_000) });

export const useWorkspaceSlots = (listingId: string | null) =>
  useQuery({
    queryKey: ['bookings', 'slots', listingId],
    queryFn: () => req<ServiceSlot[]>(Q.WORKSPACE_SLOTS, 'orqspaceServiceSlots', { listingId, from: new Date().toISOString(), to: new Date(Date.now() + 14 * 86_400_000).toISOString() }),
    enabled: !!listingId,
  });

/** Any booking / session / set-up mutation; refreshes every bookings query afterwards. */
export function useBookingMutation<T = unknown>(doc: string, key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) => req<T>(doc, key, { input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: bookingKeys.all }),
  });
}

/** One mutation for every booking action (the action name travels with each call). */
export function useBookingActions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, input }: { name: Q.BookingActionName; input: Record<string, unknown> }) => req<Booking>(Q.BOOKING_ACTIONS[name], name, { input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: bookingKeys.all });
      void qc.invalidateQueries({ queryKey: ['my-bookings'] });
    },
  });
}

export function useSessionActions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, input }: { name: Q.SessionActionName; input: Record<string, unknown> }) => req<ServiceSession>(Q.SESSION_ACTIONS[name], name, { input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: bookingKeys.all }),
  });
}
