'use client';

import '@/styles/ops-theme.css';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useFallbackInterval, useRealtimeInvalidate } from '@/features/dashboard/common/realtime/useRealtime';
import { formatAddress, formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { MY_BOOKINGS } from '@/features/dashboard/bookings/graphql/bookings.graphql';
import { useBookingActions } from '@/features/dashboard/bookings/hooks/useBookings';
import { partyLabel, SERVICE_TYPE_LABEL, type Booking } from '@/features/dashboard/bookings/types/booking.types';
import { ActionButton, InlineError } from '@/features/dashboard/orders/components/cards/parts';
import { formatDuration } from '@/features/dashboard/orders/utils/order-display';
import { MY_RENTALS, useRentalActions, type Rental } from '@/features/dashboard/rentals/rentals.data';
import { graphqlClient } from '@/lib/graphqlClient';
import { cn } from '@/lib/utils';

const when = (v: string) => new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The customer's service bookings and rentals (account centre → My bookings). */
export function MyBookingsPage() {
  const [tab, setTab] = useState<'services' | 'rentals'>('services');
  useRealtimeInvalidate(['booking.updated', 'session.updated', 'rental.updated'], [['my-bookings']]);
  const interval = useFallbackInterval(60_000);
  const bookings = useQuery({ queryKey: ['my-bookings', 'services'], queryFn: async () => (await graphqlClient.request<{ myServiceBookings: { items: Booking[] } }>(MY_BOOKINGS)).myServiceBookings.items, refetchInterval: interval });
  const rentals = useQuery({ queryKey: ['my-bookings', 'rentals'], queryFn: async () => (await graphqlClient.request<{ myRentals: { items: Rental[] } }>(MY_RENTALS)).myRentals.items, refetchInterval: interval });
  return (
    <div className="ops-theme mx-auto w-full max-w-2xl space-y-5">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">My bookings</h1>
        <div role="tablist" className="flex rounded-full bg-muted p-1 text-sm">
          {(['services', 'rentals'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn('rounded-full px-3 py-1', tab === t ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>
              {t === 'services' ? 'Services' : 'Rentals'}
            </button>
          ))}
        </div>
      </div>
      {tab === 'services' ? (
        <div className="space-y-3">
          {!bookings.data && <Skeleton className="h-40" />}
          {bookings.data?.length === 0 && <p className="rounded-xl border border-border p-6 text-center text-sm text-muted-foreground">No bookings yet.</p>}
          {bookings.data?.map((b) => <MyBooking key={b.id} b={b} />)}
        </div>
      ) : (
        <div className="space-y-3">
          {!rentals.data && <Skeleton className="h-40" />}
          {rentals.data?.length === 0 && <p className="rounded-xl border border-border p-6 text-center text-sm text-muted-foreground">No rentals yet.</p>}
          {rentals.data?.map((r) => <MyRental key={r.id} r={r} />)}
        </div>
      )}
    </div>
  );
}

function MyBooking({ b }: { b: Booking }) {
  const action = useBookingActions();
  const [proposing, setProposing] = useState(false);
  const [at, setAt] = useState('');
  const run = (name: Parameters<typeof action.mutate>[0]['name'], input: Record<string, unknown> = {}) => action.mutate({ name, input: { bookingId: b.id, ...input } }, { onSuccess: () => setProposing(false) });
  const workspaceProposed = b.status === 'TIME_PROPOSED' && b.proposedByRole !== 'CUSTOMER';
  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{b.title}</p>
          <p className="text-xs text-muted-foreground">
            {b.orqspaceName} · {SERVICE_TYPE_LABEL[b.serviceType]} · {partyLabel(b.serviceType, b.guests)}
          </p>
        </div>
        <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', b.status === 'COMPLETED' ? 'bg-green-100 text-green-800' : ['CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW'].includes(b.status) ? 'bg-red-50 text-red-700' : 'bg-muted')}>
          {b.statusTitle}
        </span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-sm">
        <CalendarClock className="size-4" aria-hidden /> {b.scheduledStart ? when(b.scheduledStart) : `Requested ${when(b.requestedStart)}`}
        {b.status === 'IN_PROGRESS' && b.remainingMinutes !== null && <span className="text-muted-foreground"> · {b.remainingMinutes} min left</span>}
      </p>
      {b.serviceType === 'AT_CUSTOMER_LOCATION' ? <p className="text-xs text-muted-foreground">At {formatAddress(b.serviceAddress)}</p> : b.serviceAddress && <p className="text-xs text-muted-foreground">At {formatAddress(b.serviceAddress)}</p>}
      {b.serviceType === 'AT_CUSTOMER_LOCATION' && b.assignedStaffName && !['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW'].includes(b.status) && (
        <p className="mt-2 text-sm">
          Coming to you: <span className="font-semibold">{b.assignedStaffName}</span>
          {b.assignedStaffPhone && (
            <a href={`tel:${b.assignedStaffPhone}`} className="text-muted-foreground">
              {' '}
              · {b.assignedStaffPhone}
            </a>
          )}
        </p>
      )}
      {workspaceProposed && (
        <div className="mt-3 rounded-lg bg-sky-50 p-3 text-sm">
          The provider suggested <span className="font-semibold">{when(b.proposedStart!)}</span>
          {b.proposalNote ? ` — “${b.proposalNote}”` : ''}
        </div>
      )}
      {b.status === 'TIME_PROPOSED' && b.proposedByRole === 'CUSTOMER' && <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm">You asked to move it to {when(b.proposedStart!)} — waiting for the provider.</p>}
      {b.meetingLink && (
        <a href={b.meetingLink} target="_blank" rel="noreferrer" className="mt-3 block truncate rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background">
          Join online: {b.meetingLink}
        </a>
      )}
      {(b.rejectionReason || b.cancellationReason) && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">{b.rejectionReason ?? b.cancellationReason}</p>}
      <p className="mt-2 text-xs text-muted-foreground">
        {formatMoney(b.totalAmount)} · {b.paymentMethod === 'COD' ? 'Pay at the service' : 'Online'} · {b.bookingNumber}
      </p>
      {proposing && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (at) run('proposeMyBookingTime', { start: new Date(at).toISOString() });
          }}
        >
          <label htmlFor={`mb-${b.id}`} className="sr-only">
            New time
          </label>
          <input id={`mb-${b.id}`} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-border px-2 text-sm" />
          <ActionButton type="submit" className="h-9" disabled={!at || action.isPending}>
            Send
          </ActionButton>
        </form>
      )}
      <InlineError message={action.error ? gqlErrorMessage(action.error) : null} />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {b.actions.includes('CANCEL') && (
          <button type="button" className="mr-auto text-xs text-red-600 hover:underline" onClick={() => run('cancelMyServiceBooking', { reason: 'Cancelled by the customer' })}>
            Cancel booking
          </button>
        )}
        {b.actions.includes('ARRIVED') && (
          <ActionButton variant="soft" className="h-9" onClick={() => run('markArrivedForBooking')}>
            I’m here
          </ActionButton>
        )}
        {b.actions.includes('PROPOSE') && !proposing && (
          <ActionButton variant="soft" className="h-9" onClick={() => setProposing(true)}>
            {workspaceProposed ? 'Suggest another time' : b.status === 'CONFIRMED' ? 'Reschedule' : 'Change time'}
          </ActionButton>
        )}
        {b.actions.includes('DECLINE_PROPOSAL') && (
          <ActionButton variant="decline" className="h-9" onClick={() => run('respondToWorkspaceProposal', { accept: false })}>
            Decline
          </ActionButton>
        )}
        {b.actions.includes('ACCEPT_PROPOSAL') && (
          <ActionButton variant="accept" className="h-9" onClick={() => run('respondToWorkspaceProposal', { accept: true })}>
            Accept new time
          </ActionButton>
        )}
      </div>
    </article>
  );
}

function MyRental({ r }: { r: Rental }) {
  const action = useRentalActions();
  const [extendTo, setExtendTo] = useState('');
  const run = (name: Parameters<typeof action.mutate>[0]['name'], input: Record<string, unknown> = {}) => action.mutate({ name, input: { rentalId: r.id, ...input } });
  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {r.title} {r.quantity > 1 && `× ${r.quantity}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {when(r.startAt)} → return by {when(r.endAt)}
          </p>
        </div>
        <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', r.isOverdue ? 'bg-red-600 text-white' : 'bg-muted')}>{r.isOverdue ? 'OVERDUE' : r.statusTitle}</span>
      </div>
      {r.isOverdue && <p className="mt-2 text-sm font-medium text-red-600">Overdue by {formatDuration(r.overdueMinutes)} — please return it; late fees apply.</p>}
      {r.remainingMinutes !== null && !r.isOverdue && (
        <p className="mt-2 flex items-center gap-1.5 text-sm">
          <KeyRound className="size-4" aria-hidden /> {formatDuration(r.remainingMinutes)} left
        </p>
      )}
      {r.pendingExtension && <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-sm">Extension to {when(r.pendingExtension.requestedEndAt)} requested (+{formatMoney(r.pendingExtension.additionalAmount)}).</p>}
      <p className="mt-2 text-xs text-muted-foreground">
        {r.finalAmount ? `Final amount ${formatMoney(r.finalAmount)}` : `Total ${formatMoney(r.totalAmount)}`}
        {Number(r.depositAmount) > 0 && ` · deposit ${formatMoney(r.depositAmount)}`} · {r.rentalNumber}
      </p>
      {r.actions.includes('EXTEND') && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (extendTo) run('requestRentalExtension', { newEndAt: new Date(extendTo).toISOString() });
          }}
        >
          <label htmlFor={`ext-${r.id}`} className="sr-only">
            New return time
          </label>
          <input id={`ext-${r.id}`} type="datetime-local" value={extendTo} onChange={(e) => setExtendTo(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-border px-2 text-sm" />
          <ActionButton type="submit" variant="soft" className="h-9" disabled={!extendTo || action.isPending}>
            Extend rental
          </ActionButton>
        </form>
      )}
      <InlineError message={action.error ? gqlErrorMessage(action.error) : null} />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {r.actions.includes('CANCEL') && (
          <button type="button" className="mr-auto text-xs text-red-600 hover:underline" onClick={() => run('cancelMyRental', { reason: 'Cancelled by the customer' })}>
            Cancel rental
          </button>
        )}
        {r.actions.includes('CLOSE_EARLY') && (
          <ActionButton variant="soft" className="h-9" onClick={() => run('requestEarlyRentalReturn')}>
            Return early
          </ActionButton>
        )}
      </div>
    </article>
  );
}
