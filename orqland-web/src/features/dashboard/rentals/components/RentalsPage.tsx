'use client';

import '@/styles/ops-theme.css';
import { AlarmClock, IndianRupee, Inbox, KeyRound, PackageCheck } from 'lucide-react';
import { useState } from 'react';
import { ReasonDialog } from '@/features/dashboard/common/components/ReasonDialog';
import { useActiveOrqspaceId } from '@/features/dashboard/common/hooks/useActiveOrqspaceId';
import { useRealtimeInvalidate, useRealtimeRoom } from '@/features/dashboard/common/realtime/useRealtime';
import { formatAddress, formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { ActionButton, Chip, InlineError, SplitCard, type ChipTone } from '@/features/dashboard/orders/components/cards/parts';
import { formatDuration } from '@/features/dashboard/orders/utils/order-display';
import { cn } from '@/lib/utils';
import { useOrqspaceRentals, useRentalActions, useRentalOfferings, useRentalSummary, type Rental, type RentalQueue } from '../rentals.data';

const TABS: { key: RentalQueue; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'REQUESTS', label: 'Requests' },
  { key: 'UPCOMING', label: 'Confirmed' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'OVERDUE', label: 'Overdue' },
  { key: 'RETURNS', label: 'Returned · inspect' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
];
const when = (v: string) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Rentals — seller workflow (Order lifecycle PDF "RENTAL"). */
export function RentalsPage() {
  const orqspaceId = useActiveOrqspaceId();
  const [tab, setTab] = useState<RentalQueue>('ALL');
  const [setup, setSetup] = useState(false);
  const summary = useRentalSummary(orqspaceId);
  const list = useOrqspaceRentals(orqspaceId, tab);
  useRealtimeRoom('orqspace', orqspaceId);
  useRealtimeInvalidate(['rental.updated'], [['rentals']]);
  if (!orqspaceId) return <p className="rounded-2xl bg-white p-10 text-center text-[14px] text-gray-600 shadow-sm">Open a workspace to manage its rentals.</p>;
  const count = (q: RentalQueue) => summary.data?.tabs.find((t) => t.queue === q)?.count ?? 0;
  return (
    <div className="-m-4 min-h-[calc(100vh-68px)] bg-[#f3f4f6] p-4 text-gray-950 md:-m-6 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight">Rentals</h1>
          <p className="text-[12.5px] text-gray-500">Requests, handovers, extensions, returns and inspection — overdue rentals are flagged automatically.</p>
        </div>
        <ActionButton variant="soft" onClick={() => setSetup((s) => !s)}>
          {setup ? 'Back to rentals' : 'Rental set-up'}
        </ActionButton>
      </header>
      <section aria-label="Summary" className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={<IndianRupee className="size-5" />} tone="bg-green-100 text-green-700" label="Revenue" value={summary.data ? formatMoney(summary.data.totalRevenue) : '—'} foot="closed this month" />
        <Stat icon={<Inbox className="size-5" />} tone="bg-sky-100 text-sky-700" label="Requests" value={summary.data?.requests ?? '—'} foot="to review" />
        <Stat icon={<KeyRound className="size-5" />} tone="bg-violet-100 text-violet-700" label="Active" value={summary.data?.active ?? '—'} foot="with customers" />
        <Stat icon={<AlarmClock className="size-5" />} tone={summary.data?.overdue ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-500'} label="Overdue" value={summary.data?.overdue ?? '—'} foot="past the return time" danger={!!summary.data?.overdue} />
      </section>
      {setup ? (
        <RentalSetup orqspaceId={orqspaceId} />
      ) : (
        <>
          <nav aria-label="Rental status" className="-mx-4 mt-6 overflow-x-auto px-4 md:mx-0 md:px-0">
            <div role="tablist" className="flex w-max gap-2">
              {TABS.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={cn('flex h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold', tab === t.key ? 'bg-gray-950 text-white' : 'bg-white text-gray-700 shadow-sm')}>
                  {t.label}
                  {t.key !== 'ALL' && count(t.key) > 0 && <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px]', tab === t.key ? 'bg-white/20' : t.key === 'OVERDUE' ? 'bg-red-100 text-red-700' : 'bg-gray-100')}>{count(t.key)}</span>}
                </button>
              ))}
            </div>
          </nav>
          {list.error && <InlineError message={gqlErrorMessage(list.error)} />}
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            {list.data?.items.map((r) => <RentalCard key={r.id} r={r} />)}
            {list.data && !list.data.items.length && <p className="rounded-2xl bg-white p-10 text-center text-[13px] text-gray-500 shadow-sm xl:col-span-2">Nothing here right now.</p>}
          </div>
        </>
      )}
    </div>
  );
}

function RentalCard({ r }: { r: Rental }) {
  const action = useRentalActions();
  const [dialog, setDialog] = useState<null | 'reject' | 'cancel' | 'inspect'>(null);
  const run = (name: Parameters<typeof action.mutate>[0]['name'], input: Record<string, unknown> = {}, done?: () => void) => action.mutate({ name, input: { rentalId: r.id, ...input } }, { onSuccess: () => done?.() });
  const tone: ChipTone = r.isOverdue ? 'red' : r.status === 'ACTIVE' ? 'green' : r.status === 'REQUESTED' ? 'blue' : ['CANCELLED', 'REJECTED'].includes(r.status) ? 'gray' : 'amber';
  const error = action.error ? gqlErrorMessage(action.error) : null;
  const btn = (key: string, label: string, onClick: () => void, variant: 'ink' | 'soft' | 'accept' | 'decline' = 'ink') =>
    r.actions.includes(key) && (
      <ActionButton key={key} variant={variant} disabled={action.isPending} onClick={onClick}>
        {label}
      </ActionButton>
    );
  return (
    <SplitCard
      label={`Rental ${r.rentalNumber}`}
      urgent={r.isOverdue ? 'overdue' : null}
      left={
        <>
          <div>
            <Chip tone={tone}>{r.isOverdue ? 'Overdue' : 'Status'}</Chip>
            <h3 className={cn('mt-2 text-[22px] font-extrabold uppercase leading-tight tracking-tight', r.isOverdue && 'text-red-600')}>{r.statusTitle}</h3>
            <p className="text-[11.5px] text-gray-500">
              {r.isOverdue ? <span className="font-semibold text-red-600">Return was due {when(r.endAt)} · overdue by {formatDuration(r.overdueMinutes)}</span> : r.remainingMinutes !== null ? `${formatDuration(r.remainingMinutes)} left · return by ${when(r.endAt)}` : `${when(r.startAt)} → ${when(r.endAt)}`}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Item</p>
            <p className="text-[20px] font-bold leading-tight">
              {r.title} {r.quantity > 1 && <span className="text-gray-500">× {r.quantity}</span>}
            </p>
            <p className="text-[12.5px] text-gray-600">
              {formatMoney(r.rateAmount)} / {r.rateUnit.toLowerCase()} · {r.units} {r.rateUnit.toLowerCase()}
              {r.units > 1 ? 's' : ''} · {r.mode === 'INSTANT' ? 'Instant' : 'Scheduled'}
            </p>
          </div>
          <dl className="mt-auto grid grid-cols-2 gap-2 text-[12px]">
            <Cell label="Handover">{r.handoverMethod === 'SELLER_DELIVERY' ? 'You deliver' : 'Customer picks up'}</Cell>
            <Cell label="Return">{r.returnMethod === 'SELLER_PICKUP' ? 'You collect' : 'Customer returns'}</Cell>
          </dl>
        </>
      }
      right={
        <>
          <div className="rounded-xl bg-gray-100 p-3">
            <p className="text-[15px] font-semibold">{r.customerSnapshot.name}</p>
            <p className="text-[12.5px] text-gray-500">{r.customerSnapshot.phone ?? '—'}</p>
            {r.addressSnapshot && <p className="mt-1 truncate text-[12px] text-gray-600">{formatAddress(r.addressSnapshot)}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
            <Line label="Rental">{formatMoney(r.baseAmount)}</Line>
            {Number(r.extensionAmount) > 0 && <Line label="Extensions">{formatMoney(r.extensionAmount)}</Line>}
            {Number(r.lateFeeAmount) > 0 && <Line label="Late fee">{formatMoney(r.lateFeeAmount)}</Line>}
            {Number(r.damageAmount) > 0 && <Line label="Damage">{formatMoney(r.damageAmount)}</Line>}
            {Number(r.adjustmentAmount) !== 0 && <Line label="Early return">{formatMoney(r.adjustmentAmount)}</Line>}
            <Line label={r.finalAmount ? 'Final amount' : 'Total'} strong>
              {formatMoney(r.totalAmount)}
            </Line>
            {Number(r.depositAmount) > 0 && <Line label="Deposit">{formatMoney(r.depositAmount)}</Line>}
          </dl>
          {r.pendingExtension && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-[12.5px]">
              <p className="font-semibold">Extension requested to {when(r.pendingExtension.requestedEndAt)}</p>
              <p className="text-gray-600">Extra {formatMoney(r.pendingExtension.additionalAmount)}{r.pendingExtension.note ? ` · “${r.pendingExtension.note}”` : ''}</p>
              <div className="mt-2 flex gap-2">
                <ActionButton variant="decline" className="h-8 text-[12px]" disabled={action.isPending} onClick={() => run('respondToRentalExtension', { approve: false })}>
                  Reject
                </ActionButton>
                <ActionButton variant="accept" className="h-8 text-[12px]" disabled={action.isPending} onClick={() => run('respondToRentalExtension', { approve: true })}>
                  Approve
                </ActionButton>
              </div>
            </div>
          )}
          {r.earlyClosureRequestedAt && r.status === 'ACTIVE' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
              Early return requested by {r.earlyClosureRequestedByRole === 'CUSTOMER' ? 'the customer' : 'you'}{r.earlyClosureNote ? ` — “${r.earlyClosureNote}”` : ''}. Confirm the return when the item is back; unused {r.rateUnit.toLowerCase()}s are refunded.
            </p>
          )}
          {(r.rejectionReason || r.cancellationReason || r.inspectionNotes) && <p className="rounded-lg bg-gray-100 px-3 py-2 text-[12.5px] text-gray-700">{r.rejectionReason ?? r.cancellationReason ?? `${r.itemCondition}: ${r.inspectionNotes}`}</p>}
          <InlineError message={dialog ? null : error} />
          <div className="mt-auto flex flex-wrap justify-end gap-2">
            {r.actions.includes('CANCEL') && (
              <button type="button" onClick={() => setDialog('cancel')} className="mr-auto text-[12px] text-red-600 hover:underline">
                Cancel
              </button>
            )}
            {btn('REJECT', 'Reject', () => setDialog('reject'), 'decline')}
            {btn('ACCEPT', 'Accept', () => run('acceptRental'), 'accept')}
            {btn('CONFIRM_PICKUP', 'Confirm pickup', () => run('confirmRentalHandover'))}
            {btn('START_DELIVERY', 'Start delivery', () => run('startRentalDelivery'))}
            {btn('CONFIRM_DELIVERED', 'Confirm delivered', () => run('confirmRentalHandover'))}
            {!r.earlyClosureRequestedAt && btn('CLOSE_EARLY', 'Close early', () => run('closeRentalEarly'), 'soft')}
            {btn('START_PICKUP', 'Start pickup', () => run('startRentalReturnPickup'))}
            {btn('CONFIRM_RETURNED', 'Confirm item returned', () => run('confirmRentalReturn'))}
            {btn('CONFIRM_COLLECTED', 'Confirm item collected', () => run('confirmRentalReturn'))}
            {btn('INSPECT', 'Inspect & close', () => setDialog('inspect'))}
            {btn('MARK_PAID', 'Mark paid', () => run('markRentalPaid'), 'soft')}
          </div>
          {(dialog === 'reject' || dialog === 'cancel') && (
            <ReasonDialog
              open
              onOpenChange={(o) => !o && setDialog(null)}
              title={dialog === 'reject' ? 'Reject this rental request?' : 'Cancel this rental?'}
              description="The customer sees your reason."
              confirmLabel={dialog === 'reject' ? 'Reject request' : 'Cancel rental'}
              destructive
              pending={action.isPending}
              error={error}
              onConfirm={(reason) => run(dialog === 'reject' ? 'rejectRental' : 'cancelRentalByWorkspace', { reason }, () => setDialog(null))}
            />
          )}
          {dialog === 'inspect' && <InspectDialog r={r} onClose={() => setDialog(null)} />}
        </>
      }
    />
  );
}

/** "Inspect returned item": condition, damage / missing items and their charge → completed with the final amount. */
function InspectDialog({ r, onClose }: { r: Rental; onClose: () => void }) {
  const action = useRentalActions();
  const [condition, setCondition] = useState<'GOOD' | 'DAMAGED' | 'MISSING_ITEMS'>('GOOD');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <div role="dialog" aria-modal aria-label="Inspect returned item" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate({ name: 'inspectRental', input: { rentalId: r.id, condition, damageAmount: condition === 'GOOD' ? undefined : amount || '0', notes: notes || undefined } }, { onSuccess: onClose });
        }}
      >
        <h2 className="text-[17px] font-bold">Inspect {r.title}</h2>
        <fieldset className="flex gap-2 text-[13px]">
          {(['GOOD', 'DAMAGED', 'MISSING_ITEMS'] as const).map((c) => (
            <label key={c} className={cn('flex-1 cursor-pointer rounded-lg border px-2 py-2 text-center', condition === c ? 'border-gray-950 bg-gray-100 font-semibold' : 'border-gray-200')}>
              <input type="radio" name="condition" className="sr-only" checked={condition === c} onChange={() => setCondition(c)} />
              {c === 'GOOD' ? 'Good' : c === 'DAMAGED' ? 'Damaged' : 'Missing items'}
            </label>
          ))}
        </fieldset>
        {condition !== 'GOOD' && (
          <>
            <label className="grid gap-1 text-[12px] font-medium text-gray-600">
              Charge (₹)
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-10 rounded-lg border border-gray-300 px-3" />
            </label>
            <label className="grid gap-1 text-[12px] font-medium text-gray-600">
              What is damaged or missing?
              <textarea required value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-20 rounded-lg border border-gray-300 px-3 py-2 text-[13px]" />
            </label>
          </>
        )}
        <InlineError message={action.error ? gqlErrorMessage(action.error) : null} />
        <div className="flex justify-end gap-2">
          <ActionButton variant="soft" onClick={onClose}>
            Back
          </ActionButton>
          <ActionButton type="submit" disabled={action.isPending}>
            <PackageCheck className="size-4" /> Close rental
          </ActionButton>
        </div>
      </form>
    </div>
  );
}

function RentalSetup({ orqspaceId }: { orqspaceId: string }) {
  const offerings = useRentalOfferings(orqspaceId);
  const action = useRentalActions();
  return (
    <div className="mt-6 space-y-3">
      {offerings.data?.map((o) => (
        <form
          key={o.listingId}
          className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto_auto_auto_auto_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            action.mutate({
              name: 'upsert',
              input: {
                listingId: o.listingId,
                rateUnit: f.get('rateUnit'),
                depositAmount: String(f.get('deposit') || '0'),
                lateFeePerUnit: String(f.get('lateFee') || '0'),
                maxUnits: Number(f.get('maxUnits')),
                isActive: f.get('active') === 'on',
              },
            });
          }}
        >
          <div>
            <p className="text-[15px] font-bold">{o.title}</p>
            <p className="text-[12px] text-gray-500">
              {formatMoney(o.rate)} per unit · stock {o.stock ?? 'unlimited'} · {o.configured ? (o.isActive ? 'Rentable' : 'Paused') : 'Not set up'}
            </p>
          </div>
          <label className="grid gap-1 text-[11.5px] text-gray-500">
            Per
            <select name="rateUnit" defaultValue={o.rateUnit} className="h-9 rounded-lg border border-gray-300 px-2 text-[13px]">
              <option value="DAY">Day</option>
              <option value="HOUR">Hour</option>
            </select>
          </label>
          <label className="grid gap-1 text-[11.5px] text-gray-500">
            Deposit
            <input name="deposit" defaultValue={o.depositAmount} className="h-9 w-24 rounded-lg border border-gray-300 px-2 text-[13px]" />
          </label>
          <label className="grid gap-1 text-[11.5px] text-gray-500">
            Late fee / unit
            <input name="lateFee" defaultValue={o.lateFeePerUnit} className="h-9 w-24 rounded-lg border border-gray-300 px-2 text-[13px]" />
          </label>
          <label className="grid gap-1 text-[11.5px] text-gray-500">
            Max units
            <input name="maxUnits" type="number" defaultValue={o.maxUnits} className="h-9 w-20 rounded-lg border border-gray-300 px-2 text-[13px]" />
          </label>
          <div className="flex items-end gap-2">
            <label className="flex items-center gap-1 text-[12px]">
              <input name="active" type="checkbox" defaultChecked={o.configured ? o.isActive : true} /> Rentable
            </label>
            <ActionButton type="submit" className="h-9" disabled={action.isPending}>
              Save
            </ActionButton>
          </div>
        </form>
      ))}
      {offerings.data?.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-[13px] text-gray-500 shadow-sm">No rental listings in this workspace yet.</p>}
      <InlineError message={action.error ? gqlErrorMessage(action.error) : null} />
    </div>
  );
}

function Stat({ icon, tone, label, value, foot, danger }: { icon: React.ReactNode; tone: string; label: string; value: React.ReactNode; foot: string; danger?: boolean }) {
  return (
    <div className="flex items-start gap-4 rounded-2xl bg-white p-5 shadow-sm">
      <span aria-hidden className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', tone)}>
        {icon}
      </span>
      <span>
        <span className="block text-[12.5px] font-medium text-gray-500">{label}</span>
        <span className={cn('block text-[28px] font-extrabold leading-tight tabular-nums', danger && 'text-red-600')}>{value}</span>
        <span className="text-[12px] text-gray-500">{foot}</span>
      </span>
    </div>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-gray-100 px-3 py-2">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="text-[13px] font-semibold">{children}</dd>
    </div>
  );
}

function Line({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <>
      <dt className={cn('text-gray-500', strong && 'font-semibold text-gray-950')}>{label}</dt>
      <dd className={cn('text-right tabular-nums', strong && 'font-bold')}>{children}</dd>
    </>
  );
}
