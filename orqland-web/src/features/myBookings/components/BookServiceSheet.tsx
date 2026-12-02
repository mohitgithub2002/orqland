'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { BOOKABLE_SERVICES, BOOKABLE_SESSIONS, BUSY_TIMES, OPEN_SLOTS } from '@/features/dashboard/bookings/graphql/bookings.graphql';
import { useBookingActions } from '@/features/dashboard/bookings/hooks/useBookings';
import { SERVICE_TYPE_LABEL, type ServiceOffering, type ServiceSession, type ServiceSlot } from '@/features/dashboard/bookings/types/booking.types';
import { ActionButton, InlineError } from '@/features/dashboard/orders/components/cards/parts';
import { RENTABLE_ITEMS, useRentalActions, type RentalOffering } from '@/features/dashboard/rentals/rentals.data';
import { useCheckoutAddresses } from '@/features/myOrders/hooks/useMyOrders';
import { graphqlClient } from '@/lib/graphqlClient';
import { cn } from '@/lib/utils';

const key = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);
const when = (v: string) => new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const clock = (v: string) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
/** Mirrors BOOKING_MIN_NOTICE_MINUTES: bookings must be at least one hour ahead. */
const MIN_NOTICE_MINUTES = 60;
/** Local "YYYY-MM-DDTHH:mm" for datetime-local inputs. */
const localInput = (ms: number) => new Date(ms - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/**
 * Book a workspace's services (slot or request), seats in its sessions, or rent its items.
 * Open it from the listing page's "Book" / "Rent" button with the workspace id.
 */
export function BookServiceSheet({ open, onOpenChange, orqspaceId, onBooked }: { open: boolean; onOpenChange: (o: boolean) => void; orqspaceId: string; onBooked?: () => void }) {
  const services = useQuery({ queryKey: ['book', 'services', orqspaceId], enabled: open, queryFn: async () => (await graphqlClient.request<{ bookableServices: ServiceOffering[] }>(BOOKABLE_SERVICES, { orqspaceId })).bookableServices });
  const sessions = useQuery({ queryKey: ['book', 'sessions', orqspaceId], enabled: open, queryFn: async () => (await graphqlClient.request<{ bookableSessions: ServiceSession[] }>(BOOKABLE_SESSIONS, { orqspaceId })).bookableSessions });
  const items = useQuery({ queryKey: ['book', 'rentals', orqspaceId], enabled: open, queryFn: async () => (await graphqlClient.request<{ rentableItems: RentalOffering[] }>(RENTABLE_ITEMS, { orqspaceId })).rentableItems });
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="ops-theme max-w-md overflow-y-auto p-6">
        <SheetTitle>Book or rent</SheetTitle>
        <SheetDescription>Choose a service, a session or an item.</SheetDescription>
        <div className="mt-4 space-y-2">
          {services.data?.map((s) => (
            <Choice key={s.listingId} id={s.listingId} pick={pick} setPick={setPick} title={s.title} sub={`${SERVICE_TYPE_LABEL[s.serviceType]} · ${s.durationMinutes} min · ${formatMoney(s.price)}`}>
              {['EVENT', 'WORKSHOP', 'ONLINE'].includes(s.serviceType) ? null : <ServiceForm s={s} onBooked={onBooked} />}
            </Choice>
          ))}
          {sessions.data?.map((s) => (
            <Choice key={s.id} id={s.id} pick={pick} setPick={setPick} title={s.title} sub={`${SERVICE_TYPE_LABEL[s.serviceType]} · ${when(s.startsAt)} · ${s.available} seats left · ${formatMoney(s.seatPrice)}`}>
              <SessionForm s={s} onBooked={onBooked} />
            </Choice>
          ))}
          {items.data?.map((r) => (
            <Choice key={r.listingId} id={r.listingId} pick={pick} setPick={setPick} title={`Rent: ${r.title}`} sub={`${formatMoney(r.rate)} per ${r.rateUnit.toLowerCase()} · deposit ${formatMoney(r.depositAmount)}`}>
              <RentalForm r={r} onBooked={onBooked} />
            </Choice>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Choice({ id, pick, setPick, title, sub, children }: { id: string; pick: string | null; setPick: (id: string | null) => void; title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className={cn('rounded-xl border p-3', pick === id ? 'border-foreground' : 'border-border')}>
      <button type="button" onClick={() => setPick(pick === id ? null : id)} className="w-full text-left" aria-expanded={pick === id}>
        <span className="block font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{sub}</span>
      </button>
      {pick === id && <div className="mt-3 space-y-2">{children}</div>}
    </div>
  );
}

function ServiceForm({ s, onBooked }: { s: ServiceOffering; onBooked?: () => void }) {
  const dineIn = s.serviceType === 'DINE_IN';
  const slots = useQuery({
    queryKey: ['book', 'slots', s.listingId],
    enabled: s.allowSlotBooking,
    queryFn: async () => (await graphqlClient.request<{ serviceSlots: ServiceSlot[] }>(OPEN_SLOTS, { listingId: s.listingId, from: new Date().toISOString(), to: new Date(Date.now() + 14 * 86_400_000).toISOString() })).serviceSlots,
  });
  // Times already booked (one customer at a time): shown as unavailable before the customer picks.
  const busy = useQuery({
    queryKey: ['book', 'busy', s.listingId],
    enabled: s.allowRequests && !dineIn,
    queryFn: async () =>
      (await graphqlClient.request<{ serviceBusyTimes: { start: string; end: string }[] }>(BUSY_TIMES, { listingId: s.listingId, from: new Date().toISOString(), to: new Date(Date.now() + 14 * 86_400_000).toISOString() })).serviceBusyTimes,
  });
  const addresses = useCheckoutAddresses(s.serviceType === 'AT_CUSTOMER_LOCATION');
  const book = useBookingActions();
  const [slotId, setSlotId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [guests, setGuests] = useState(1);
  const chosenSlot = slots.data?.find((sl) => sl.id === slotId);
  const maxParty = dineIn && chosenSlot ? Math.min(s.maxGuests, chosenSlot.available) : s.maxGuests;
  const fromMs = from ? new Date(from).getTime() : null;
  const toMs = fromMs === null ? null : to ? new Date(to).getTime() : fromMs + s.durationMinutes * 60_000;
  const tooSoon = fromMs !== null && fromMs < Date.now() + MIN_NOTICE_MINUTES * 60_000;
  const clash = fromMs !== null && toMs !== null ? busy.data?.find((b) => overlaps(fromMs, toMs, new Date(b.start).getTime(), new Date(b.end).getTime())) : undefined;
  const sameDayBusy = fromMs !== null ? (busy.data ?? []).filter((b) => new Date(b.start).toDateString() === new Date(fromMs).toDateString()) : [];
  const submit = () =>
    book.mutate(
      {
        name: 'bookService',
        input: {
          idempotencyKey: key(),
          listingId: s.listingId,
          slotId: slotId ?? undefined,
          requestedStart: slotId ? undefined : new Date(from).toISOString(),
          requestedEnd: slotId || !to ? undefined : new Date(to).toISOString(),
          guests,
          paymentMethod: 'COD',
          addressId: s.serviceType === 'AT_CUSTOMER_LOCATION' ? addresses.data?.[0]?.id : undefined,
        },
      },
      {
        onSuccess: () => {
          // Seats left / booked times changed.
          if (s.allowSlotBooking) void slots.refetch();
          if (s.allowRequests && !dineIn) void busy.refetch();
          onBooked?.();
        },
      },
    );
  return (
    <>
      {s.allowSlotBooking && (
        <div className="flex flex-wrap gap-1.5">
          {slots.data?.map((sl) => {
            const full = sl.available <= 0;
            return (
              <button
                key={sl.id}
                type="button"
                disabled={full}
                aria-label={full ? `${when(sl.startsAt)} — booked` : undefined}
                onClick={() => {
                  setSlotId(sl.id === slotId ? null : sl.id);
                  setGuests((g) => Math.max(1, Math.min(g, dineIn ? sl.available : s.maxGuests)));
                }}
                className={cn(
                  'rounded-md border px-2 py-1 text-xs',
                  slotId === sl.id ? 'border-foreground bg-foreground text-background' : 'border-border',
                  full && 'cursor-not-allowed border-dashed text-muted-foreground line-through',
                )}
              >
                {when(sl.startsAt)}
                {full ? ' · Booked' : dineIn ? ` · ${sl.available} seats left` : ''}
              </button>
            );
          })}
          {slots.data?.length === 0 && <p className="text-xs text-muted-foreground">No open slots.</p>}
        </div>
      )}
      {s.allowRequests && !dineIn && !slotId && (
        <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <label className="grid gap-1">
            Preferred from
            <input type="datetime-local" min={localInput(Date.now() + (MIN_NOTICE_MINUTES + 5) * 60_000)} value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
          </label>
          <label className="grid gap-1">
            Until (optional)
            <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
          </label>
        </div>
      )}
      {s.allowRequests && !dineIn && !slotId && sameDayBusy.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Already booked that day: {sameDayBusy.map((b) => `${clock(b.start)}–${clock(b.end)}`).join(', ')}
        </p>
      )}
      {!slotId && tooSoon && <p className="text-xs text-red-600">Choose a time at least 1 hour from now.</p>}
      {!slotId && clash && (
        <p className="text-xs text-red-600">
          {clock(clash.start)}–{clock(clash.end)} is already booked. Choose another time.
        </p>
      )}
      {(s.maxGuests > 1 || dineIn) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{dineIn ? 'Seats' : 'Guests'}</span>
          <Stepper value={guests} max={maxParty} onChange={setGuests} label={dineIn ? 'seats' : 'guests'} />
          <span>
            {dineIn && chosenSlot && chosenSlot.available < s.maxGuests ? `${chosenSlot.available} left in this slot` : `Up to ${s.maxGuests} per booking`}
            {s.priceUnit === 'PER_PERSON' && guests > 1 ? ` · ${formatMoney(Number(s.price) * guests)} total` : ''}
          </span>
        </div>
      )}
      <InlineError message={book.error ? gqlErrorMessage(book.error) : null} />
      {book.data && !book.isPending && (
        <p role="status" className="text-xs text-green-700">
          {book.data.status === 'CONFIRMED' ? `Booked · #${book.data.bookingNumber.slice(-6)} is confirmed` : `Sent · #${book.data.bookingNumber.slice(-6)} is waiting for the provider to accept`}
        </p>
      )}
      <ActionButton className="w-full" disabled={book.isPending || (dineIn ? !slotId : !slotId && (!from || tooSoon || !!clash))} onClick={submit}>
        {slotId ? (dineIn ? `Book ${guests} seat${guests === 1 ? '' : 's'}` : 'Book this slot') : dineIn ? 'Choose a time slot' : 'Send request'}
      </ActionButton>
    </>
  );
}

/** − n + picker for seats / guests (a number box was easy to get stuck at 1 on phones). */
function Stepper({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label: string }) {
  const set = (n: number) => onChange(Math.max(1, Math.min(Math.max(1, max), n)));
  return (
    <span className="inline-flex items-center rounded-md border border-border text-foreground">
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= 1} onClick={() => set(value - 1)} className="h-8 w-8 text-base disabled:opacity-40">
        −
      </button>
      <span aria-live="polite" className="min-w-8 text-center text-sm font-medium tabular-nums">
        {value}
      </span>
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + 1)} className="h-8 w-8 text-base disabled:opacity-40">
        +
      </button>
    </span>
  );
}

function SessionForm({ s, onBooked }: { s: ServiceSession; onBooked?: () => void }) {
  const book = useBookingActions();
  const [guests, setGuests] = useState(1);
  return (
    <>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>Seats</span>
        <Stepper value={guests} max={s.available} onChange={setGuests} label="seats" />
        <span>{s.available} left</span>
      </div>
      <InlineError message={book.error ? gqlErrorMessage(book.error) : null} />
      <ActionButton className="w-full" disabled={book.isPending} onClick={() => book.mutate({ name: 'bookSessionSeat', input: { idempotencyKey: key(), sessionId: s.id, guests, paymentMethod: 'COD' } }, { onSuccess: () => onBooked?.() })}>
        Book {guests} seat{guests > 1 ? 's' : ''}
      </ActionButton>
    </>
  );
}

function RentalForm({ r, onBooked }: { r: RentalOffering; onBooked?: () => void }) {
  const rent = useRentalActions();
  const addresses = useCheckoutAddresses(true);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [delivery, setDelivery] = useState(false);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        <label className="grid gap-1">
          From
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
        </label>
        <label className="grid gap-1">
          Return by
          <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
        </label>
      </div>
      {r.offersDelivery && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={delivery} onChange={(e) => setDelivery(e.target.checked)} /> Deliver and collect it (to my address)
        </label>
      )}
      <InlineError message={rent.error ? gqlErrorMessage(rent.error) : null} />
      <ActionButton
        className="w-full"
        disabled={rent.isPending || !start || !end}
        onClick={() =>
          rent.mutate(
            {
              name: 'requestRental',
              input: {
                idempotencyKey: key(),
                listingId: r.listingId,
                mode: 'SCHEDULED',
                startAt: new Date(start).toISOString(),
                endAt: new Date(end).toISOString(),
                handoverMethod: delivery ? 'SELLER_DELIVERY' : 'CUSTOMER_PICKUP',
                returnMethod: delivery ? 'SELLER_PICKUP' : 'CUSTOMER_RETURN',
                addressId: delivery ? addresses.data?.[0]?.id : undefined,
                paymentMethod: 'COD',
              },
            },
            { onSuccess: () => onBooked?.() },
          )
        }
      >
        Request rental
      </ActionButton>
    </>
  );
}
