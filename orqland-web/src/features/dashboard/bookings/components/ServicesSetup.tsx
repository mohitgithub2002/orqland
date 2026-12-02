'use client';

import { useState } from 'react';
import { formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { ActionButton, InlineError } from '@/features/dashboard/orders/components/cards/parts';
import * as Q from '../graphql/bookings.graphql';
import { useBookingMutation, useServiceOfferings, useWorkspaceSlots } from '../hooks/useBookings';
import { SERVICE_TYPE_LABEL, type ServiceOffering, type ServiceType } from '../types/booking.types';

/** Seat booking: customers book several seats at once unless the workspace says otherwise. */
const DINE_IN_SEATS_PER_BOOKING = 10;
const isAppointment = (t: ServiceType) => !['EVENT', 'WORKSHOP', 'ONLINE'].includes(t);

/** How each service listing is booked (type, duration, slots / requests, guests) and its published slots. */
export function ServicesSetup({ orqspaceId }: { orqspaceId: string }) {
  const offerings = useServiceOfferings(orqspaceId);
  const [creating, setCreating] = useState(false);
  return (
    <div className="mt-6 space-y-3">
      {creating ? (
        <NewServiceForm orqspaceId={orqspaceId} onDone={() => setCreating(false)} />
      ) : (
        <div className="flex justify-end">
          <ActionButton onClick={() => setCreating(true)}>+ New service</ActionButton>
        </div>
      )}
      {offerings.error && <InlineError message={gqlErrorMessage(offerings.error)} />}
      {offerings.data?.length === 0 && !creating && <p className="rounded-2xl bg-white p-8 text-center text-[13px] text-gray-500 shadow-sm">No services yet. Create your first one with “New service”.</p>}
      {offerings.data?.map((o) => <OfferingRow key={o.listingId} o={o} />)}
    </div>
  );
}

/** "Create new service": name, price and how it is booked, in one step. Slots can be published right after. */
function NewServiceForm({ orqspaceId, onDone }: { orqspaceId: string; onDone: () => void }) {
  const create = useBookingMutation(Q.CREATE_SERVICE, 'createService');
  const [v, setV] = useState({
    title: '',
    description: '',
    price: '',
    serviceType: 'AT_PROVIDER_LOCATION' as ServiceType,
    durationMinutes: 60,
    maxGuests: 1,
    priceUnit: 'PER_PERSON' as 'PER_PERSON' | 'PER_BOOKING',
    allowSlotBooking: true,
    allowRequests: true,
  });
  const appointment = isAppointment(v.serviceType);
  const dineIn = v.serviceType === 'DINE_IN';
  const price = Number(v.price);
  const priceOk = v.price.trim() !== '' && Number.isFinite(price) && price >= 0;
  const valid = v.title.trim().length >= 2 && priceOk && (dineIn || !appointment || v.allowSlotBooking || v.allowRequests);
  const setType = (t: ServiceType) =>
    setV((p) => ({ ...p, serviceType: t, maxGuests: t === 'DINE_IN' && p.maxGuests <= 1 ? DINE_IN_SEATS_PER_BOOKING : t !== 'DINE_IN' && p.serviceType === 'DINE_IN' ? 1 : p.maxGuests }));
  const submit = () =>
    create.mutate(
      {
        orqspaceId,
        title: v.title.trim(),
        description: v.description.trim() || undefined,
        price: Math.round(price * 100) / 100,
        serviceType: v.serviceType,
        durationMinutes: v.durationMinutes,
        ...(appointment ? { maxGuests: v.maxGuests, priceUnit: v.priceUnit } : {}),
        ...(dineIn ? { allowSlotBooking: true, allowRequests: false } : appointment ? { allowSlotBooking: v.allowSlotBooking, allowRequests: v.allowRequests } : {}),
      },
      { onSuccess: onDone },
    );
  return (
    <form
      className="rounded-2xl bg-white p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) submit();
      }}
    >
      <h3 className="text-[16px] font-bold">New service</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-[11.5px] font-medium text-gray-500 sm:col-span-2">
          Name
          <input autoFocus required minLength={2} maxLength={255} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="e.g. Haircut, Dinner table, Home cleaning" className="h-9 rounded-lg border border-gray-300 px-2 text-[13px] text-gray-950" />
        </label>
        <label className="grid gap-1 text-[11.5px] font-medium text-gray-500">
          Price (₹)
          <input required type="number" inputMode="decimal" min={0} step="0.01" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} className="h-9 rounded-lg border border-gray-300 px-2 text-[13px] text-gray-950" />
        </label>
        <Pick label="Service type" value={v.serviceType} onChange={(x) => setType(x as ServiceType)} options={Object.entries(SERVICE_TYPE_LABEL)} />
        <label className="grid gap-1 text-[11.5px] font-medium text-gray-500 sm:col-span-2 lg:col-span-4">
          Description (optional)
          <textarea maxLength={2000} rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-[13px] text-gray-950" />
        </label>
        <Num label="Duration (min)" value={v.durationMinutes} onChange={(x) => setV({ ...v, durationMinutes: x })} />
        {appointment && <Num label={dineIn ? 'Max seats per booking' : 'Max guests'} value={v.maxGuests} onChange={(x) => setV({ ...v, maxGuests: x })} />}
        {appointment && (
          <Pick
            label="Price is"
            value={v.priceUnit}
            onChange={(x) => setV({ ...v, priceUnit: x as 'PER_PERSON' | 'PER_BOOKING' })}
            options={[
              ['PER_PERSON', dineIn ? 'Per seat' : 'Per person'],
              ['PER_BOOKING', 'Per booking'],
            ]}
          />
        )}
        {dineIn && <p className="self-end text-[12px] text-gray-600">After saving, publish time slots with the number of seats.</p>}
        {!appointment && <p className="self-end text-[12px] text-gray-600">After saving, create dated sessions in the Sessions tab.</p>}
        {appointment && !dineIn && (
          <fieldset className="text-[12px] text-gray-600">
            <legend className="font-medium text-gray-500">Customers can</legend>
            <label className="mt-1 flex items-center gap-1.5">
              <input type="checkbox" checked={v.allowSlotBooking} onChange={(e) => setV({ ...v, allowSlotBooking: e.target.checked })} /> book a slot
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={v.allowRequests} onChange={(e) => setV({ ...v, allowRequests: e.target.checked })} /> request a time
            </label>
          </fieldset>
        )}
      </div>
      <InlineError message={create.error ? gqlErrorMessage(create.error) : null} />
      <div className="mt-3 flex justify-end gap-2">
        <ActionButton type="button" variant="soft" onClick={onDone}>
          Cancel
        </ActionButton>
        <ActionButton type="submit" disabled={!valid || create.isPending}>
          {create.isPending ? 'Creating…' : 'Create service'}
        </ActionButton>
      </div>
    </form>
  );
}

function OfferingRow({ o }: { o: ServiceOffering }) {
  const save = useBookingMutation(Q.UPSERT_OFFERING, 'upsertServiceOffering');
  const [v, setV] = useState({ serviceType: o.serviceType, durationMinutes: o.durationMinutes, allowSlotBooking: o.allowSlotBooking, allowRequests: o.allowRequests, maxGuests: o.maxGuests, priceUnit: o.priceUnit, isActive: o.configured ? o.isActive : true });
  const appointment = isAppointment(v.serviceType);
  const dineIn = v.serviceType === 'DINE_IN';
  return (
    <article className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-bold">{o.title}</h3>
          <p className="text-[12px] text-gray-500">
            {formatMoney(o.price)} · {o.configured ? (o.isActive ? 'Taking bookings' : 'Paused') : 'Not set up yet'}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] font-medium">
          <input type="checkbox" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} /> Taking bookings
        </label>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Pick
          label="Service type"
          value={v.serviceType}
          onChange={(x) => setV({ ...v, serviceType: x as ServiceType, maxGuests: x === 'DINE_IN' && v.maxGuests <= 1 ? DINE_IN_SEATS_PER_BOOKING : v.maxGuests })}
          options={Object.entries(SERVICE_TYPE_LABEL)}
        />
        <Num label="Duration (min)" value={v.durationMinutes} onChange={(x) => setV({ ...v, durationMinutes: x })} />
        {appointment && <Num label={dineIn ? 'Max seats per booking' : 'Max guests'} value={v.maxGuests} onChange={(x) => setV({ ...v, maxGuests: x })} />}
        {appointment && (
          <Pick
            label="Price"
            value={v.priceUnit}
            onChange={(x) => setV({ ...v, priceUnit: x as 'PER_PERSON' | 'PER_BOOKING' })}
            options={[
              ['PER_PERSON', 'Per person'],
              ['PER_BOOKING', 'Per booking'],
            ]}
          />
        )}
        {dineIn && <p className="self-end text-[12px] text-gray-600">Customers book seats in the time slots you publish below.</p>}
        {appointment && !dineIn && (
          <fieldset className="text-[12px] text-gray-600">
            <legend className="font-medium text-gray-500">Customers can</legend>
            <label className="mt-1 flex items-center gap-1.5">
              <input type="checkbox" checked={v.allowSlotBooking} onChange={(e) => setV({ ...v, allowSlotBooking: e.target.checked })} /> book a slot
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={v.allowRequests} onChange={(e) => setV({ ...v, allowRequests: e.target.checked })} /> request a time
            </label>
          </fieldset>
        )}
      </div>
      <InlineError message={save.error ? gqlErrorMessage(save.error) : null} />
      <div className="mt-3 flex justify-end">
        <ActionButton disabled={save.isPending} onClick={() => save.mutate({ listingId: o.listingId, ...v, ...(dineIn ? { allowSlotBooking: true, allowRequests: false } : {}) })}>
          {save.isPending ? 'Saving…' : 'Save'}
        </ActionButton>
      </div>
      {o.configured && o.allowSlotBooking && appointment && <Slots listingId={o.listingId} seats={o.serviceType === 'DINE_IN'} />}
    </article>
  );
}

/** "Publish slots": a day and the start times; each slot lasts the service duration. */
function Slots({ listingId, seats }: { listingId: string; seats?: boolean }) {
  const slots = useWorkspaceSlots(listingId);
  const create = useBookingMutation(Q.CREATE_SLOTS, 'createServiceSlots');
  const [day, setDay] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [times, setTimes] = useState('10:00, 11:00, 12:00, 15:00');
  const [capacity, setCapacity] = useState(seats ? 20 : 1);
  const publish = () => {
    const startTimes = times
      .split(/[,\s]+/)
      .filter((t) => /^\d{1,2}:\d{2}$/.test(t))
      .map((t) => new Date(`${day}T${t.padStart(5, '0')}`).toISOString());
    if (startTimes.length) create.mutate({ listingId, startTimes, capacity });
  };
  return (
    <div className="mt-4 border-t border-gray-100 pt-3">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">{seats ? 'Time slots & seats (next 14 days)' : 'Slots (next 14 days)'}</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {(slots.data ?? []).map((s) => (
          <li key={s.id} className={s.available ? 'rounded-md bg-gray-100 px-2 py-1 text-[12px]' : 'rounded-md bg-gray-950 px-2 py-1 text-[12px] text-white'}>
            {new Date(s.startsAt).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · {s.booked}/{s.capacity}
            {seats ? ' seats booked' : ''}
          </li>
        ))}
        {slots.data?.length === 0 && <li className="text-[12px] text-gray-500">No slots published yet.</li>}
      </ul>
      <div className="mt-2 flex flex-wrap items-end gap-2 text-[12px]">
        <label className="grid gap-0.5 text-gray-500">
          Day
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-9 rounded-lg border border-gray-300 px-2" />
        </label>
        <label className="grid min-w-[200px] flex-1 gap-0.5 text-gray-500">
          Start times
          <input value={times} onChange={(e) => setTimes(e.target.value)} className="h-9 rounded-lg border border-gray-300 px-2" />
        </label>
        <label className="grid gap-0.5 text-gray-500">
          {seats ? 'Seats' : 'Places'}
          <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="h-9 w-16 rounded-lg border border-gray-300 px-2" />
        </label>
        <ActionButton variant="soft" className="h-9" disabled={create.isPending} onClick={publish}>
          Publish slots
        </ActionButton>
      </div>
      <InlineError message={create.error ? gqlErrorMessage(create.error) : null} />
    </div>
  );
}

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="grid gap-1 text-[11.5px] font-medium text-gray-500">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-[13px] text-gray-950">
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="grid gap-1 text-[11.5px] font-medium text-gray-500">
      {label}
      <input type="number" min={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-9 rounded-lg border border-gray-300 px-2 text-[13px] text-gray-950" />
    </label>
  );
}
