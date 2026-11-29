'use client';

import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { ReasonDialog } from '@/features/dashboard/common/components/ReasonDialog';
import { useNow } from '@/features/dashboard/common/hooks/useNow';
import { formatAddress, formatMoney, timeAgo } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { ActionButton, Chip, InlineError, PieTimer, SplitCard, type ChipTone } from '@/features/dashboard/orders/components/cards/parts';
import { cn } from '@/lib/utils';
import type { BookingActionName } from '../graphql/bookings.graphql';
import { useBookingActions } from '../hooks/useBookings';
import { SERVICE_TYPE_LABEL, type Booking } from '../types/booking.types';

const fmtDate = (v: string) => new Date(v).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
const fmtTime = (v: string) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
/** "Jan 15, 2026 at 3.00pm" (Figma) */
const fmtWhen = (v: string) => `${fmtDate(v)} at ${fmtTime(v)}`;
const payLabel = (b: Booking) => (b.paymentMethod === 'COD' ? 'Cash on Delivery' : 'Online payment') + (b.paymentStatus === 'PAID' ? ' · Paid' : '');
const priceLabel = (b: Booking) => (b.priceUnit === 'PER_PERSON' ? 'Per person' : 'Per booking');

/** Picks the card for the booking's state (Figma: request card, getting ready / in-progress card, completed card). */
export function BookingCard({ booking }: { booking: Booking }) {
  if (booking.status === 'PENDING' || booking.status === 'TIME_PROPOSED') return <RequestCard b={booking} />;
  if (booking.status === 'COMPLETED') return <CompletedBookingCard b={booking} />;
  if (['REJECTED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(booking.status)) return <ClosedBookingCard b={booking} />;
  return <ActiveBookingCard b={booking} />;
}

export function useRun(id: string) {
  const m = useBookingActions();
  const run = (name: BookingActionName, input: Record<string, unknown> = {}, onSuccess?: () => void) =>
    m.mutate({ name, input: { bookingId: id, ...input } }, { onSuccess: () => onSuccess?.() });
  return { run, pending: m.isPending, error: m.error ? gqlErrorMessage(m.error) : null };
}

/** Request card (Figma 3): booking details, the requested slot, "Req Time change", Accept / Decline. */
function RequestCard({ b }: { b: Booking }) {
  const { run, pending, error } = useRun(b.id);
  const [proposeAt, setProposeAt] = useState('');
  const [declineOpen, setDeclineOpen] = useState(false);
  const waitingForCustomer = b.status === 'TIME_PROPOSED' && b.proposedByRole !== 'CUSTOMER';
  const customerProposed = b.status === 'TIME_PROPOSED' && b.proposedByRole === 'CUSTOMER';
  const instant = b.mode === 'REQUEST';
  return (
    <SplitCard
      label={`Booking ${b.bookingNumber}`}
      left={
        <>
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="font-mono font-semibold uppercase text-gray-400">Booking #{b.bookingNumber.slice(-6)}</span>
            <span className="inline-flex items-center gap-1.5 text-sky-600">
              <span aria-hidden className="size-2 rounded-full bg-sky-500" /> Received {timeAgo(b.createdAt)}
            </span>
          </div>
          <ServiceImage b={b} className="aspect-[16/9]" />
          <div>
            <p className="text-[20px] font-bold leading-tight text-gray-950">{b.title}</p>
            <p className="mt-1 flex items-center gap-3 text-[20px] font-semibold text-gray-950">
              {formatMoney(b.unitPrice)}
              <span className="h-6 w-px bg-gray-300" aria-hidden />
              <span className="text-[17px] font-bold">{priceLabel(b)}</span>
            </p>
          </div>
          <dl className="mt-auto grid grid-cols-2 divide-x divide-gray-200 text-[12px]">
            <div className="pr-3">
              <dt className="font-semibold uppercase tracking-wide text-gray-400">Distance</dt>
              <dd className="mt-1 text-[13.5px] font-semibold">{b.distanceKm ? `${Math.round(Number(b.distanceKm))} KM` : b.serviceType === 'AT_CUSTOMER_LOCATION' ? '—' : 'At your place'}</dd>
            </div>
            <div className="pl-3">
              <dt className="font-semibold uppercase tracking-wide text-gray-400">Duration</dt>
              <dd className="mt-1 text-[13.5px] font-semibold">{b.durationMinutes} mins</dd>
            </div>
          </dl>
        </>
      }
      right={
        <>
          <p className="text-[13px] font-medium uppercase tracking-wide text-gray-500">Service details</p>
          <dl className="divide-y divide-gray-200 text-[13px]">
            <Row label="Customer">{b.customerSnapshot.name}</Row>
            <Row label="Contact">{b.customerSnapshot.phone ? <a href={`tel:${b.customerSnapshot.phone}`}>{b.customerSnapshot.phone}</a> : '—'}</Row>
            <Row label="Service type">
              <span className="rounded-md bg-sky-100 px-2 py-0.5 font-semibold text-gray-950">{SERVICE_TYPE_LABEL[b.serviceType]}</span>
            </Row>
            <Row label="Payment">{payLabel(b)}</Row>
            <Row label="Address">
              <span className="inline-flex items-center gap-1.5">
                <span className="max-w-[160px] truncate">{formatAddress(b.serviceAddress)}</span> <MapPin aria-hidden className="size-4" />
              </span>
            </Row>
            {b.guests > 1 && <Row label="Guests">{b.guests} people</Row>}
          </dl>
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-[12.5px]">
            <p className="text-gray-800">
              {b.customerSnapshot.name} {instant ? 'requested for instant booking' : 'booked a slot'}
              {b.customerNote ? ` — “${b.customerNote}”` : ''}
            </p>
            <p className="mt-2 text-[12px] font-semibold uppercase tracking-wide text-gray-950">{customerProposed ? 'Customer proposed' : 'Requested slot'}</p>
            <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 text-[11px] text-gray-600">
              <dt className="uppercase">Booking time</dt>
              <dd>{customerProposed ? `${fmtTime(b.proposedStart!)} – ${fmtTime(b.proposedEnd!)}` : `${fmtTime(b.requestedStart)} – ${fmtTime(b.requestedEnd)}`}</dd>
              <dt className="uppercase">Booking date</dt>
              <dd>{fmtDate(customerProposed ? b.proposedStart! : b.requestedStart)}</dd>
            </dl>
          </div>
          {waitingForCustomer ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900" role="status">
              You proposed {fmtWhen(b.proposedStart!)} — waiting for {b.customerSnapshot.name.split(' ')[0]} to accept or suggest another time.
            </p>
          ) : (
            b.actions.includes('PROPOSE') && (
              <form
                className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-[12.5px]"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (proposeAt) run('proposeBookingTime', { start: new Date(proposeAt).toISOString() }, () => setProposeAt(''));
                }}
              >
                <label htmlFor={`req-${b.id}`} className="text-gray-700">
                  Req Time change:
                </label>
                <input id={`req-${b.id}`} type="datetime-local" value={proposeAt} onChange={(e) => setProposeAt(e.target.value)} className="h-8 min-w-[150px] rounded-md border border-gray-300 px-2 text-[12px] underline" />
                <button type="submit" disabled={!proposeAt || pending} className="h-7 rounded-md bg-gray-950 px-3 text-[11px] font-semibold text-white disabled:opacity-40">
                  Send Request
                </button>
              </form>
            )
          )}
          <InlineError message={declineOpen ? null : error} />
          <div className="mt-auto grid grid-cols-2 gap-3 pt-1">
            {customerProposed ? (
              <>
                <ActionButton variant="decline" disabled={pending} onClick={() => run('respondToCustomerProposal', { accept: false })} className="h-12 text-[16px]">
                  Keep time
                </ActionButton>
                <ActionButton variant="accept" disabled={pending} onClick={() => run('respondToCustomerProposal', { accept: true })} className="h-12 text-[16px]">
                  Accept time
                </ActionButton>
              </>
            ) : (
              <>
                <ActionButton variant="accept" disabled={pending || !b.actions.includes('ACCEPT')} onClick={() => run('acceptBooking')} className="h-12 text-[16px]">
                  Accept
                </ActionButton>
                <ActionButton variant="decline" onClick={() => setDeclineOpen(true)} className="h-12 text-[16px]">
                  Decline
                </ActionButton>
              </>
            )}
          </div>
          {declineOpen && (
            <ReasonDialog
              open
              onOpenChange={(o) => !o && setDeclineOpen(false)}
              title="Decline this booking?"
              description="The customer sees your reason."
              confirmLabel="Decline booking"
              destructive
              pending={pending}
              error={error}
              onConfirm={(reason) => run('rejectBooking', { reason }, () => setDeclineOpen(false))}
            />
          )}
        </>
      }
    />
  );
}

/** Getting ready / waiting / on the way / service in-progress (Figma 2). */
function ActiveBookingCard({ b }: { b: Booking }) {
  const now = useNow(30_000);
  const { run, pending, error } = useRun(b.id);
  const [cancelOpen, setCancelOpen] = useState(false);
  const atCustomer = b.serviceType === 'AT_CUSTOMER_LOCATION';
  const tone: ChipTone = b.status === 'IN_PROGRESS' ? 'blue' : b.delayMinutes > 0 ? 'red' : 'green';
  const remaining = b.serviceStartedAt ? Math.max(0, Math.ceil((new Date(b.serviceStartedAt).getTime() + b.durationMinutes * 60_000 - now) / 60_000)) : null;
  const progress = b.serviceStartedAt ? Math.min(1, (now - new Date(b.serviceStartedAt).getTime()) / (b.durationMinutes * 60_000)) : 0;
  const stepInput = b.nextStep === 'COMPLETED' ? { paymentCollected: b.paymentMethod === 'COD' } : {};
  const stepAction: Partial<Record<string, BookingActionName>> = {
    PREPARING: 'startBookingPreparation',
    READY: 'markBookingReady',
    TRAVELLING: 'startBookingTravel',
    ARRIVED: 'markArrivedAtCustomer',
    IN_PROGRESS: 'startBookingService',
    COMPLETED: 'completeBookingService',
  };
  return (
    <SplitCard
      label={`Booking ${b.bookingNumber}`}
      urgent={b.delayMinutes > 0 && b.status !== 'IN_PROGRESS' ? 'overdue' : null}
      left={
        <>
          <div>
            <Chip tone={tone}>Status</Chip>
            <h3 className="mt-2 text-[24px] font-extrabold uppercase leading-tight tracking-tight text-gray-950">{b.statusTitle}</h3>
            <p className="text-[11.5px] text-gray-500">
              {b.status === 'IN_PROGRESS' ? `Started ${timeAgo(b.serviceStartedAt)}` : `Estimated time & date on ${fmtWhen(b.startsAt)}`}
              {b.delayMinutes > 0 && b.status !== 'IN_PROGRESS' && <span className="font-semibold text-red-600"> · Delayed by {b.delayMinutes} min</span>}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Service name</p>
            <p className="text-[24px] font-extrabold leading-tight text-gray-950">{b.title}</p>
          </div>
          {b.serviceType === 'ONLINE' ? (
            <div className="mt-auto rounded-xl bg-gray-950 px-4 py-3 text-white">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/60">Online session</p>
              <p className="truncate text-[16px] font-semibold">{b.meetingLink ?? 'Meeting link not added yet'}</p>
              <p className="text-[11px] text-white/60">Sent to participants with the reminders an hour before</p>
            </div>
          ) : (
            <div className="mt-auto rounded-xl bg-gray-950 px-4 py-3 text-white">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/60">{atCustomer ? 'Location' : 'Provider’s location'}</p>
              <p className="truncate text-[18px] font-semibold">{[b.serviceAddress?.doorNo, b.serviceAddress?.street].filter(Boolean).join(', ') || 'Your workspace'}</p>
              <p className="truncate text-[11px] text-white/60">{[b.serviceAddress?.landmark, b.serviceAddress?.city, b.serviceAddress?.pincode].filter(Boolean).join(', ')}</p>
            </div>
          )}
        </>
      }
      right={
        <>
          <CustomerDetails b={b} />
          <p className="text-[14px] font-semibold uppercase tracking-wide text-gray-500">
            Booking ID - <span className="font-mono text-gray-950">{b.bookingNumber.slice(-8)}</span>
          </p>
          <dl className="grid grid-cols-2 gap-2.5">
            <Tile label="Total cost">{formatMoney(b.totalAmount)}</Tile>
            <Tile label="Guest">{b.guests} {b.guests === 1 ? 'person' : 'people'}</Tile>
            <Tile label="Payment type">{b.paymentMethod === 'COD' ? 'Cash on Delivery' : 'Online'}</Tile>
            <Tile label="Service type">{SERVICE_TYPE_LABEL[b.serviceType]}</Tile>
          </dl>
          {b.customerArrivedAt && b.status !== 'IN_PROGRESS' && <p className="rounded-lg bg-green-50 px-3 py-2 text-[12.5px] text-green-800">Customer arrived {timeAgo(b.customerArrivedAt)}</p>}
          {b.status === 'IN_PROGRESS' && (
            <div className="mt-auto">
              <div className="h-2 overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Service progress">
                <div className="h-full rounded-full bg-sky-500 transition-[width]" style={{ width: `${progress * 100}%` }} />
              </div>
              <p className="mt-1.5 text-right text-[12px] font-semibold text-gray-950">
                Remaining time: <span className="text-sky-500">{remaining} min</span>
              </p>
            </div>
          )}
          <InlineError message={cancelOpen ? null : error} />
          <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
            {b.actions.includes('CANCEL') && (
              <button type="button" onClick={() => setCancelOpen(true)} className="mr-auto text-[12px] text-red-600 underline-offset-2 hover:underline">
                Cancel booking
              </button>
            )}
            {b.actions.includes('ARRIVED') && (
              <ActionButton variant="soft" disabled={pending} onClick={() => run('markBookingCustomerArrived')}>
                Customer arrived
              </ActionButton>
            )}
            {b.actions.includes('NO_SHOW') && (
              <ActionButton variant="soft" disabled={pending} onClick={() => run('markBookingNoShow')}>
                No-show
              </ActionButton>
            )}
            {b.nextStep && stepAction[b.nextStep] && (
              <ActionButton disabled={pending} onClick={() => run(stepAction[b.nextStep!]!, stepInput)} className="h-11 px-5 text-[15px]">
                {b.nextStepLabel}
              </ActionButton>
            )}
          </div>
          {cancelOpen && (
            <ReasonDialog
              open
              onOpenChange={(o) => !o && setCancelOpen(false)}
              title="Cancel this booking?"
              description="The customer sees your reason. Any online payment becomes a refund due."
              confirmLabel="Cancel booking"
              destructive
              pending={pending}
              error={error}
              onConfirm={(reason) => run('cancelBookingByWorkspace', { reason }, () => setCancelOpen(false))}
            />
          )}
        </>
      }
    />
  );
}

/** Completed (Figma 1): the ring shows how long the customer can still raise an issue. */
function CompletedBookingCard({ b }: { b: Booking }) {
  const now = useNow(60_000);
  const { run, pending, error } = useRun(b.id);
  const ends = b.supportWindowEndsAt ? new Date(b.supportWindowEndsAt).getTime() : now;
  const start = b.completedAt ? new Date(b.completedAt).getTime() : now;
  const leftH = Math.max(0, Math.ceil((ends - now) / 3_600_000));
  return (
    <SplitCard
      label={`Booking ${b.bookingNumber}`}
      left={
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <Chip tone="green">Status</Chip>
              <h3 className="mt-2 text-[26px] font-extrabold uppercase leading-tight tracking-tight text-gray-950">Completed</h3>
              <p className="text-[11.5px] text-gray-500">{b.completedAt ? fmtWhen(b.completedAt) : ''}</p>
            </div>
            <PieTimer fraction={ends > start ? (ends - now) / (ends - start) : 0} label={leftH > 0 ? `${leftH} Hours` : 'Closed'} ariaLabel={`Support window: ${leftH} hours left`} />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Service name</p>
            <p className="text-[24px] font-extrabold leading-tight text-gray-950">{b.title}</p>
          </div>
          <div className="mt-auto rounded-xl bg-gray-950 px-4 py-3 text-white">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-white/60">{b.serviceType === 'AT_CUSTOMER_LOCATION' ? 'Location' : 'Provider’s location'}</p>
            <p className="truncate text-[18px] font-semibold">{[b.serviceAddress?.doorNo, b.serviceAddress?.street].filter(Boolean).join(', ') || 'Your workspace'}</p>
            <p className="truncate text-[11px] text-white/60">{[b.serviceAddress?.landmark, b.serviceAddress?.city, b.serviceAddress?.pincode].filter(Boolean).join(', ')}</p>
          </div>
        </>
      }
      right={
        <>
          <CustomerDetails b={b} showPayment />
          <p className="text-[14px] font-semibold uppercase tracking-wide text-gray-500">
            Booking ID - <span className="font-mono text-gray-950">{b.bookingNumber.slice(-8)}</span>
          </p>
          <dl className="grid grid-cols-2 gap-2.5">
            <Tile label="Total cost & qty">
              {formatMoney(b.totalAmount)} <span className="text-[13px] font-semibold">({b.guests} per)</span>
            </Tile>
            <Tile label="Service type">{SERVICE_TYPE_LABEL[b.serviceType]}</Tile>
          </dl>
          <InlineError message={error} />
          <div className="mt-auto flex justify-center gap-2 pt-2">
            {b.actions.includes('MARK_PAID') ? (
              <ActionButton disabled={pending} onClick={() => run('markBookingPaid')} className="h-12 w-full max-w-[280px] text-[16px]">
                Mark payment received
              </ActionButton>
            ) : (
              <ActionButton disabled className="h-12 w-full max-w-[280px] text-[16px] disabled:opacity-100">
                Service Completed
              </ActionButton>
            )}
          </div>
        </>
      }
    />
  );
}

function ClosedBookingCard({ b }: { b: Booking }) {
  return (
    <SplitCard
      label={`Booking ${b.bookingNumber}`}
      left={
        <>
          <div>
            <Chip tone={b.status === 'REJECTED' || b.status === 'EXPIRED' ? 'gray' : 'red'}>Status</Chip>
            <h3 className="mt-2 text-[22px] font-extrabold uppercase leading-tight tracking-tight text-gray-950">{b.statusTitle}</h3>
            <p className="text-[11.5px] text-gray-500">For {fmtWhen(b.startsAt)}</p>
          </div>
          <p className="text-[20px] font-bold leading-tight">{b.title}</p>
        </>
      }
      right={
        <>
          <CustomerDetails b={b} />
          {(b.rejectionReason || b.cancellationReason) && <p className="rounded-lg bg-gray-100 px-3 py-2 text-[12.5px] text-gray-700">{b.rejectionReason ?? b.cancellationReason}</p>}
          {b.paymentStatus === 'REFUND_DUE' && <p className="text-[12px] font-semibold text-amber-700">Refund due: {formatMoney(b.totalAmount)}</p>}
        </>
      }
    />
  );
}

function CustomerDetails({ b, showPayment }: { b: Booking; showPayment?: boolean }) {
  const initials = b.customerSnapshot.name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div>
      <p className="mb-2 text-[13px] font-medium uppercase tracking-wide text-gray-500">Customer details</p>
      <div className="flex items-center gap-4 rounded-xl bg-gray-100 p-3 shadow-[0_2px_6px_rgba(0,0,0,0.08)]">
        <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-md bg-gray-950 text-[15px] font-semibold text-white">
          {initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[18px] font-bold text-gray-950">{b.customerSnapshot.name}</span>
          <span className="flex items-center justify-between gap-2 text-[14px] text-gray-500">
            {b.customerSnapshot.phone ?? '—'}
            {showPayment && (
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-950">
                <span aria-hidden className="size-1.5 rounded-full bg-blue-600" /> {b.paymentMethod}
              </span>
            )}
          </span>
        </span>
      </div>
    </div>
  );
}

function ServiceImage({ b, className }: { b: Booking; className?: string }) {
  return b.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={b.imageUrl} alt="" className={cn('w-full rounded-xl object-cover shadow-sm', className)} />
  ) : (
    <div aria-hidden className={cn('w-full rounded-xl bg-gray-950 shadow-sm', className)} />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <dt className="text-gray-600">{label}</dt>
      <dd className="text-right font-semibold text-gray-950">{children}</dd>
    </div>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-gray-100 px-3 py-2.5 shadow-[0_2px_6px_rgba(0,0,0,0.08)]">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-semibold leading-tight text-gray-950">{children}</dd>
    </div>
  );
}
