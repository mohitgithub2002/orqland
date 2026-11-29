'use client';

import { gql } from 'graphql-request';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFallbackInterval } from '@/features/dashboard/common/realtime/useRealtime';
import { graphqlClient } from '@/lib/graphqlClient';
import type { AddressSnapshot } from '../orders/types/order.types';

export type RentalStatus = 'REQUESTED' | 'CONFIRMED' | 'REJECTED' | 'OUT_FOR_DELIVERY' | 'ACTIVE' | 'RETURN_PICKUP' | 'RETURNED' | 'COMPLETED' | 'CANCELLED';
export type RentalQueue = 'ALL' | 'REQUESTS' | 'UPCOMING' | 'ACTIVE' | 'OVERDUE' | 'RETURNS' | 'COMPLETED' | 'CANCELLED';

export interface Rental {
  id: string;
  rentalNumber: string;
  orqspaceId: string;
  mode: 'INSTANT' | 'SCHEDULED';
  status: RentalStatus;
  statusTitle: string;
  title: string;
  imageUrl: string | null;
  quantity: number;
  rateUnit: 'HOUR' | 'DAY';
  rateAmount: string;
  depositAmount: string;
  startAt: string;
  endAt: string;
  units: number;
  handoverMethod: 'CUSTOMER_PICKUP' | 'SELLER_DELIVERY';
  returnMethod: 'CUSTOMER_RETURN' | 'SELLER_PICKUP';
  customerSnapshot: { name: string; phone: string | null };
  addressSnapshot: AddressSnapshot | null;
  customerNote: string | null;
  baseAmount: string;
  extensionAmount: string;
  lateFeeAmount: string;
  damageAmount: string;
  adjustmentAmount: string;
  totalAmount: string;
  finalAmount: string | null;
  paymentMethod: 'ONLINE' | 'COD';
  paymentStatus: string;
  handedOverAt: string | null;
  returnedAt: string | null;
  itemCondition: string | null;
  inspectionNotes: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  earlyClosureRequestedAt: string | null;
  earlyClosureRequestedByRole: string | null;
  earlyClosureNote: string | null;
  isOverdue: boolean;
  overdueMinutes: number;
  remainingMinutes: number | null;
  pendingExtension: { requestedEndAt: string; additionalAmount: string; note: string | null } | null;
  actions: string[];
  createdAt: string;
}

export interface RentalOffering {
  listingId: string;
  title: string;
  rate: string;
  rateUnit: 'HOUR' | 'DAY';
  depositAmount: string;
  minUnits: number;
  maxUnits: number;
  allowInstant: boolean;
  allowScheduled: boolean;
  offersDelivery: boolean;
  offersPickupReturn: boolean;
  lateFeePerUnit: string;
  isActive: boolean;
  configured: boolean;
  stock: number | null;
}

const ADDRESS = `recipientName recipientPhone doorNo street landmark city state pincode latitude longitude`;
export const RENTAL_FIELDS = `id rentalNumber orqspaceId mode status statusTitle title imageUrl quantity rateUnit rateAmount depositAmount startAt endAt units handoverMethod returnMethod
  customerNote baseAmount extensionAmount lateFeeAmount damageAmount adjustmentAmount totalAmount finalAmount paymentMethod paymentStatus handedOverAt returnedAt
  itemCondition inspectionNotes rejectionReason cancellationReason earlyClosureRequestedAt earlyClosureRequestedByRole earlyClosureNote isOverdue overdueMinutes remainingMinutes
  actions createdAt customerSnapshot { name phone } addressSnapshot { ${ADDRESS} } pendingExtension { requestedEndAt additionalAmount note }`;
const OFFERING = `listingId title rate rateUnit depositAmount minUnits maxUnits allowInstant allowScheduled offersDelivery offersPickupReturn lateFeePerUnit isActive configured stock`;

const m = (name: string, type: string) => gql`mutation ${name[0].toUpperCase() + name.slice(1)}($input: ${type}!) { ${name}(input: $input) { ${RENTAL_FIELDS} } }`;
export const RENTAL_ACTIONS = {
  acceptRental: m('acceptRental', 'RentalActionInput'),
  rejectRental: m('rejectRental', 'RentalReasonInput'),
  confirmRentalHandover: m('confirmRentalHandover', 'RentalActionInput'),
  startRentalDelivery: m('startRentalDelivery', 'RentalActionInput'),
  respondToRentalExtension: m('respondToRentalExtension', 'RespondToExtensionInput'),
  closeRentalEarly: m('closeRentalEarly', 'RentalActionInput'),
  startRentalReturnPickup: m('startRentalReturnPickup', 'RentalActionInput'),
  confirmRentalReturn: m('confirmRentalReturn', 'ConfirmRentalReturnInput'),
  inspectRental: m('inspectRental', 'InspectRentalInput'),
  markRentalPaid: m('markRentalPaid', 'RentalActionInput'),
  cancelRentalByWorkspace: m('cancelRentalByWorkspace', 'RentalReasonInput'),
  // customer
  requestRental: m('requestRental', 'RequestRentalInput'),
  requestRentalExtension: m('requestRentalExtension', 'RequestRentalExtensionInput'),
  requestEarlyRentalReturn: m('requestEarlyRentalReturn', 'RentalActionInput'),
  cancelMyRental: m('cancelMyRental', 'RentalReasonInput'),
} as const;
export type RentalActionName = keyof typeof RENTAL_ACTIONS;

const LIST = gql`query OrqspaceRentals($filter: OrqspaceRentalsFilterInput!) { orqspaceRentals(filter: $filter) { total items { ${RENTAL_FIELDS} } } }`;
const SUMMARY = gql`query OrqspaceRentalSummary($orqspaceId: ID!) { orqspaceRentalSummary(orqspaceId: $orqspaceId) { totalRevenue active overdue requests tabs { queue count } } }`;
const OFFERINGS = gql`query OrqspaceRentalOfferings($orqspaceId: ID!) { orqspaceRentalOfferings(orqspaceId: $orqspaceId) { ${OFFERING} } }`;
export const UPSERT_RENTAL_OFFERING = gql`mutation UpsertRentalOffering($input: UpsertRentalOfferingInput!) { upsertRentalOffering(input: $input) { ${OFFERING} } }`;
export const RENTABLE_ITEMS = gql`query RentableItems($orqspaceId: ID!) { rentableItems(orqspaceId: $orqspaceId) { ${OFFERING} } }`;
export const MY_RENTALS = gql`query MyRentals { myRentals { items { ${RENTAL_FIELDS} } } }`;

const req = async <T>(doc: string, key: string, variables: Record<string, unknown> = {}) => (await graphqlClient.request<Record<string, T>>(doc, variables))[key];

export const useOrqspaceRentals = (orqspaceId: string | null, queue: RentalQueue) =>
  useQuery({
    queryKey: ['rentals', 'list', orqspaceId, queue],
    queryFn: () => req<{ items: Rental[]; total: number }>(LIST, 'orqspaceRentals', { filter: { orqspaceId, queue, pageSize: 50 } }),
    enabled: !!orqspaceId,
    placeholderData: keepPreviousData,
    refetchInterval: useFallbackInterval(60_000),
  });
export const useRentalSummary = (orqspaceId: string | null) =>
  useQuery({
    queryKey: ['rentals', 'summary', orqspaceId],
    queryFn: () => req<{ totalRevenue: string; active: number; overdue: number; requests: number; tabs: { queue: RentalQueue; count: number }[] }>(SUMMARY, 'orqspaceRentalSummary', { orqspaceId }),
    enabled: !!orqspaceId,
    refetchInterval: useFallbackInterval(60_000),
  });
export const useRentalOfferings = (orqspaceId: string | null) =>
  useQuery({ queryKey: ['rentals', 'offerings', orqspaceId], queryFn: () => req<RentalOffering[]>(OFFERINGS, 'orqspaceRentalOfferings', { orqspaceId }), enabled: !!orqspaceId });

export function useRentalActions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, input }: { name: RentalActionName | 'upsert'; input: Record<string, unknown> }) =>
      name === 'upsert' ? req(UPSERT_RENTAL_OFFERING, 'upsertRentalOffering', { input }) : req<Rental>(RENTAL_ACTIONS[name], name, { input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rentals'] });
      void qc.invalidateQueries({ queryKey: ['my-bookings'] });
    },
  });
}
