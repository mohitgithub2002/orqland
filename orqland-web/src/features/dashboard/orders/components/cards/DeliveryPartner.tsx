'use client';

import { Bike, Phone } from 'lucide-react';
import { useState } from 'react';
import { formatKm, timeAgo } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { agentBlocker, agentStandbyNote, distanceFromPickup, rankAgent } from '@/features/dashboard/delivery/components/DispatchDialog';
import { OfferCountdown } from '@/features/dashboard/delivery/components/OfferCountdown';
import { useDeliveryAction, useDeliveryAgents, useDeliverySettings } from '@/features/dashboard/delivery/hooks/useDelivery';
import { cn } from '@/lib/utils';
import type { Order } from '../../types/order.types';
import { agentDistanceKm } from '../../utils/order-display';
import { ActionButton, InlineError } from './parts';

const AUTO = '__auto__';

/**
 * Pick who delivers while the order is still being prepared, so a partner travels to the workspace during preparation.
 * - Delivery partner: auto-assign or a connected agent. Partners already on as many deliveries as they can take are
 *   shown "At capacity" and cannot be selected (the engine refuses them too).
 * - Own staff: name + phone number, then Assign. The card then offers "Order Completed" instead of live tracking.
 */
export function AssignDeliveryPartner({ order, orqspaceId }: { order: Order; orqspaceId: string }) {
  const settings = useDeliverySettings(orqspaceId);
  const agents = useDeliveryAgents(orqspaceId, ['ACTIVE']);
  const dispatch = useDeliveryAction('dispatch');
  const [mode, setMode] = useState<'AGENT' | 'SELF'>('AGENT');
  const [choice, setChoice] = useState(AUTO);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const noPickup = settings.data && !settings.data.readyForAgentDispatch;
  const sorted = [...(agents.data ?? [])].sort(
    (a, b) => rankAgent(a) - rankAgent(b) || (distanceFromPickup(a, settings.data) ?? 99) - (distanceFromPickup(b, settings.data) ?? 99),
  );
  const assignAgent = () =>
    dispatch.mutate({ orderId: order.id, mode: 'AGENT', assignmentType: choice === AUTO ? 'AUTO' : 'MANUAL', agentUserId: choice === AUTO ? undefined : choice });
  const assignStaff = () => {
    if (!staffName.trim()) return setStaffError('Add the staff member’s name');
    if (!/^[+\d][\d\s-]{6,18}$/.test(staffPhone.trim())) return setStaffError('Add a valid phone number');
    setStaffError(null);
    dispatch.mutate({ orderId: order.id, mode: 'SELF', selfStaffName: staffName.trim(), selfStaffPhone: staffPhone.trim() });
  };

  return (
    <div className="rounded-xl border border-dashed border-gray-300 p-3">
      <div role="radiogroup" aria-label="Delivered by" className="mb-2 inline-flex rounded-lg bg-gray-100 p-0.5 text-[12px] font-semibold">
        {(['AGENT', 'SELF'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={cn('rounded-md px-2.5 py-1', mode === m ? 'bg-white text-gray-950 shadow-sm' : 'text-gray-600 hover:text-gray-900')}
          >
            {m === 'AGENT' ? 'Delivery partner' : 'Own staff'}
          </button>
        ))}
      </div>
      {mode === 'AGENT' ? (
        noPickup ? (
          <p className="text-[12px] text-gray-600">Set the pickup location in Delivery → Settings before assigning agents.</p>
        ) : (
          <div className="flex gap-2">
            <label htmlFor={`partner-${order.id}`} className="sr-only">
              Delivery partner
            </label>
            <select
              id={`partner-${order.id}`}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 text-[13px] focus-visible:outline-2 focus-visible:outline-gray-900"
            >
              <option value={AUTO}>Auto-assign (nearest)</option>
              {sorted.map((c) => {
                const blocker = agentBlocker(c);
                const km = distanceFromPickup(c, settings.data);
                return (
                  <option key={c.id} value={c.agentUserId} disabled={!!blocker}>
                    {c.agent.displayName} · {blocker ?? agentStandbyNote(c) ?? (km !== null ? `${km.toFixed(1)} km away` : 'location unknown')}
                  </option>
                );
              })}
            </select>
            <ActionButton onClick={assignAgent} disabled={dispatch.isPending}>
              {dispatch.isPending ? 'Assigning…' : 'Assign'}
            </ActionButton>
          </div>
        )
      ) : (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <label className="grid gap-0.5 text-[11px] font-medium text-gray-500">
            Name
            <input value={staffName} onChange={(e) => setStaffName(e.target.value)} maxLength={150} autoComplete="name" className="h-10 rounded-lg border border-gray-300 bg-white px-2.5 text-[13px] text-gray-950 focus-visible:outline-2 focus-visible:outline-gray-900" />
          </label>
          <label className="grid gap-0.5 text-[11px] font-medium text-gray-500">
            Phone number
            <input value={staffPhone} onChange={(e) => setStaffPhone(e.target.value)} inputMode="tel" autoComplete="tel" maxLength={20} className="h-10 rounded-lg border border-gray-300 bg-white px-2.5 text-[13px] text-gray-950 focus-visible:outline-2 focus-visible:outline-gray-900" />
          </label>
          <ActionButton className="self-end" onClick={assignStaff} disabled={dispatch.isPending}>
            {dispatch.isPending ? 'Assigning…' : 'Assign'}
          </ActionButton>
        </div>
      )}
      <InlineError message={staffError ?? (dispatch.error ? gqlErrorMessage(dispatch.error) : null)} />
    </div>
  );
}

const STEP: Record<string, string> = {
  PENDING_ASSIGNMENT: 'Looking for an agent',
  OFFERED: 'Offer sent',
  ACCEPTED: 'Accepted the delivery',
  ARRIVING_AT_PICKUP: 'Heading to the workspace',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'On the way to the customer',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery failed',
  RECALLED: 'Bringing the order back',
  RETURNED_TO_ORIGIN: 'Order returned to the workspace',
};

/** Assigned delivery partner (agent or own staff) with live progress. */
export function PartnerDetails({ order, onTrack, compact }: { order: Order; onTrack?: () => void; compact?: boolean }) {
  const d = order.delivery;
  if (!d) return null;
  const self = d.mode === 'SELF';
  const name = self ? (d.selfStaffName ?? 'Own staff') : (d.agent?.displayName ?? d.currentOffer?.agentName ?? 'Finding an agent');
  const phone = self ? d.selfStaffPhone : d.agent?.phone;
  const prePickup = ['ACCEPTED', 'ARRIVING_AT_PICKUP'].includes(d.status);
  const km = agentDistanceKm(order, prePickup ? 'pickup' : 'dropoff');
  const stale = d.agent?.lastLocationAt ? Date.now() - new Date(d.agent.lastLocationAt).getTime() > 3 * 60_000 : true;
  return (
    <div className={cn('rounded-xl bg-gray-100 p-3', d.needsAttention && 'ring-2 ring-red-300')}>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-500">{self ? 'Own delivery' : 'Delivery partner'}</p>
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-950 text-white">
          <Bike className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-gray-950">{name}</span>
          <span className="block truncate text-[11.5px] text-gray-500">
            {prePickup && km !== null && km <= 0.1 ? 'At the workspace' : (STEP[d.status] ?? d.status)}
            {!self && d.agent && ` · ${d.agent.vehicleNumberMasked}`}
          </span>
        </span>
        {phone && (
          <a href={`tel:${phone}`} aria-label={`Call ${name}`} className="flex size-9 items-center justify-center rounded-full bg-white text-gray-900 shadow-sm hover:bg-gray-50">
            <Phone className="size-4" />
          </a>
        )}
      </div>
      {!compact && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-gray-600">
          {d.status === 'OFFERED' && d.currentOffer ? (
            <OfferCountdown expiresAt={d.currentOffer.expiresAt} className="tabular-nums" />
          ) : km !== null ? (
            <span>
              {formatKm(km)} {prePickup ? 'from the workspace' : 'from the customer'}
              {stale && d.agent?.lastLocationAt && ` · seen ${timeAgo(d.agent.lastLocationAt)}`}
            </span>
          ) : (
            <span>{self ? 'Update the status as your staff delivers.' : 'Waiting for the agent’s location'}</span>
          )}
          {onTrack && !self && (
            <button type="button" onClick={onTrack} className="font-semibold text-gray-950 underline underline-offset-2">
              Track live
            </button>
          )}
        </div>
      )}
      {d.needsAttention && d.attentionReason && <p className="mt-1.5 text-[12px] text-red-700">{d.attentionReason}</p>}
    </div>
  );
}
