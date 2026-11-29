'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { BOOKABLE_SERVICES, BOOKABLE_SESSIONS, OPEN_SLOTS } from '@/features/dashboard/bookings/graphql/bookings.graphql';
import { useBookingActions } from '@/features/dashboard/bookings/hooks/useBookings';
import { SERVICE_TYPE_LABEL, type ServiceOffering, type ServiceSession, type ServiceSlot } from '@/features/dashboard/bookings/types/booking.types';
import { ActionButton, InlineError } from '@/features/dashboard/orders/components/cards/parts';
import { RENTABLE_ITEMS, useRentalActions, type RentalOffering } from '@/features/dashboard/rentals/rentals.data';
import { useCheckoutAddresses } from '@/features/myOrders/hooks/useMyOrders';
import { graphqlClient } from '@/lib/graphqlClient';
import { cn } from '@/lib/utils';

const key = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);
const when = (v: string) => new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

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
  const slots = useQuery({
    queryKey: ['book', 'slots', s.listingId],
    enabled: s.allowSlotBooking,
    queryFn: async () => (await graphqlClient.request<{ serviceSlots: ServiceSlot[] }>(OPEN_SLOTS, { listingId: s.listingId, from: new Date().toISOString(), to: new Date(Date.now() + 14 * 86_400_000).toISOString() })).serviceSlots,
  });
  const addresses = useCheckoutAddresses(s.serviceType === 'AT_CUSTOMER_LOCATION');
  const book = useBookingActions();
  const [slotId, setSlotId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [guests, setGuests] = useState(1);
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
      { onSuccess: () => onBooked?.() },
    );
  return (
    <>
      {s.allowSlotBooking && (
        <div className="flex flex-wrap gap-1.5">
          {slots.data?.map((sl) => (
            <button key={sl.id} type="button" onClick={() => setSlotId(sl.id === slotId ? null : sl.id)} className={cn('rounded-md border px-2 py-1 text-xs', slotId === sl.id ? 'border-foreground bg-foreground text-background' : 'border-border')}>
              {when(sl.startsAt)}
            </button>
          ))}
          {slots.data?.length === 0 && <p className="text-xs text-muted-foreground">No open slots.</p>}
        </div>
      )}
      {s.allowRequests && !slotId && (
        <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <label className="grid gap-1">
            Preferred from
            <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
          </label>
          <label className="grid gap-1">
            Until (optional)
            <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-md border border-border px-2 text-foreground" />
          </label>
        </div>
      )}
      {s.maxGuests > 1 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Guests
          <input type="number" min={1} max={s.maxGuests} value={guests} onChange={(e) => setGuests(Number(e.target.value))} className="h-8 w-16 rounded-md border border-border px-2 text-foreground" />
        </label>
      )}
      <InlineError message={book.error ? gqlErrorMessage(book.error) : null} />
      <ActionButton className="w-full" disabled={book.isPending || (!slotId && !from)} onClick={submit}>
        {slotId ? 'Book this slot' : 'Send request'}
      </ActionButton>
    </>
  );
}

function SessionForm({ s, onBooked }: { s: ServiceSession; onBooked?: () => void }) {
  const book = useBookingActions();
  const [guests, setGuests] = useState(1);
  return (
    <>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Seats
        <input type="number" min={1} max={s.available} value={guests} onChange={(e) => setGuests(Number(e.target.value))} className="h-8 w-16 rounded-md border border-border px-2 text-foreground" />
      </label>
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
