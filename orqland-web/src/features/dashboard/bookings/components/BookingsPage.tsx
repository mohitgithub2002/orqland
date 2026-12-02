'use client';

import '@/styles/ops-theme.css';
import { CalendarCheck2, CheckCircle2, IndianRupee, Inbox, Timer } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useActiveOrqspaceId } from '@/features/dashboard/common/hooks/useActiveOrqspaceId';
import { useRealtimeInvalidate, useRealtimeRoom } from '@/features/dashboard/common/realtime/useRealtime';
import { formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { cn } from '@/lib/utils';
import { bookingKeys, useBookingSummary, useOrqspaceBookings } from '../hooks/useBookings';
import { BOOKING_TABS, type BookingQueue } from '../types/booking.types';
import { BookingCard } from './BookingCards';
import { CustomerArrivedPopup } from './CustomerArrivedPopup';
import { ServicesSetup } from './ServicesSetup';
import { SessionsPanel } from './SessionsPanel';

type View = 'bookings' | 'sessions' | 'setup';

/**
 * Service bookings (Order lifecycle PDF "SERVICE"): appointment requests and slot bookings with time proposals, the
 * service steps per type, events / workshops / online sessions, and the service set-up (type, duration, slots).
 */
export function BookingsPage() {
  const orqspaceId = useActiveOrqspaceId();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = (['bookings', 'sessions', 'setup'].includes(params.get('view') ?? '') ? params.get('view') : 'bookings') as View;
  const queue = (BOOKING_TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'ALL') as BookingQueue;
  const summary = useBookingSummary(orqspaceId);
  useRealtimeRoom('orqspace', orqspaceId);
  useRealtimeInvalidate(['booking.updated', 'session.updated'], [bookingKeys.all]);
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) (v === null ? p.delete(k) : p.set(k, v));
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };
  if (!orqspaceId) return <p className="rounded-2xl bg-white p-10 text-center text-[14px] text-gray-600 shadow-sm">Open a workspace to manage its bookings.</p>;
  const count = (q: BookingQueue) => summary.data?.tabs.find((t) => t.queue === q)?.count ?? 0;

  return (
    <div className="-m-4 min-h-[calc(100vh-68px)] bg-[#f3f4f6] p-4 text-gray-950 md:-m-6 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight">Bookings</h1>
          <p className="text-[12.5px] text-gray-500">Appointments, requests and time changes, sessions, and how each service is booked.</p>
        </div>
        <div role="tablist" aria-label="Bookings views" className="flex gap-1 rounded-full bg-white p-1 shadow-sm">
          {(
            [
              ['bookings', 'Bookings'],
              ['sessions', 'Events & sessions'],
              ['setup', 'Service set-up'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => set({ view: k === 'bookings' ? null : k })} className={cn('h-9 rounded-full px-4 text-[13px] font-semibold', view === k ? 'bg-gray-950 text-white' : 'text-gray-700 hover:bg-gray-50')}>
              {label}
            </button>
          ))}
        </div>
      </header>

      <section aria-label="Summary" className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Summary icon={<IndianRupee className="size-5" />} tone="bg-green-100 text-green-700" label="Total sales" value={summary.data ? formatMoney(summary.data.totalSales) : '—'} foot="completed this month" />
        <Summary icon={<Inbox className="size-5" />} tone="bg-sky-100 text-sky-700" label="New" value={summary.data?.requests ?? '—'} foot="due within the hour" onClick={() => set({ view: null, tab: 'REQUESTS' })} />
        <Summary icon={<Timer className="size-5" />} tone="bg-amber-100 text-amber-700" label="Ongoing" value={summary.data?.ongoing ?? '—'} foot={`${summary.data?.today ?? 0} processing`} onClick={() => set({ view: null, tab: 'ONGOING' })} />
        <Summary icon={<CheckCircle2 className="size-5" />} tone="bg-violet-100 text-violet-700" label="Completed" value={summary.data?.completed ?? '—'} foot="this month" onClick={() => set({ view: null, tab: 'COMPLETED' })} />
      </section>

      {view === 'bookings' && (
        <>
          <nav aria-label="Booking status" className="-mx-4 mt-6 overflow-x-auto px-4 md:mx-0 md:px-0">
            <div role="tablist" className="flex w-max gap-2">
              {BOOKING_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={queue === t.key}
                  onClick={() => set({ tab: t.key === 'ALL' ? null : t.key })}
                  className={cn('flex h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold', queue === t.key ? 'bg-gray-950 text-white' : 'bg-white text-gray-700 shadow-sm hover:bg-gray-50')}
                >
                  {t.label}
                  {t.key !== 'ALL' && count(t.key) > 0 && <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] tabular-nums', queue === t.key ? 'bg-white/20' : 'bg-gray-100')}>{count(t.key)}</span>}
                </button>
              ))}
            </div>
          </nav>
          <BookingGrid orqspaceId={orqspaceId} queue={queue} />
        </>
      )}
      {view === 'sessions' && <SessionsPanel orqspaceId={orqspaceId} />}
      {view === 'setup' && <ServicesSetup orqspaceId={orqspaceId} />}
      <CustomerArrivedPopup orqspaceId={orqspaceId} />
    </div>
  );
}

function BookingGrid({ orqspaceId, queue }: { orqspaceId: string; queue: BookingQueue }) {
  const list = useOrqspaceBookings(orqspaceId, queue, 1, 24);
  if (list.error) return <p className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{gqlErrorMessage(list.error)}</p>;
  if (!list.isLoading && !list.data?.items.length) {
    return (
      <div className="mt-5 rounded-2xl bg-white p-10 text-center shadow-sm">
        <CalendarCheck2 aria-hidden className="mx-auto size-6 text-gray-400" />
        <p className="mt-2 text-[16px] font-semibold">Nothing here right now</p>
        <p className="mt-1 text-[13px] text-gray-500">Bookings move into this tab as their status changes.</p>
      </div>
    );
  }
  return (
    <div className="mt-5 grid gap-4 xl:grid-cols-2">
      {list.isLoading ? Array.from({ length: 2 }, (_, i) => <div key={i} className="h-[340px] animate-pulse rounded-2xl bg-white" />) : list.data!.items.map((b) => <BookingCard key={b.id} booking={b} />)}
    </div>
  );
}

function Summary({ icon, tone, label, value, foot, onClick }: { icon: React.ReactNode; tone: string; label: string; value: React.ReactNode; foot: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag {...(onClick ? { type: 'button' as const, onClick } : {})} className="flex items-start gap-4 rounded-2xl bg-white p-5 text-left shadow-sm hover:shadow-md">
      <span aria-hidden className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', tone)}>
        {icon}
      </span>
      <span>
        <span className="block text-[12.5px] font-medium text-gray-500">{label}</span>
        <span className="block text-[28px] font-extrabold leading-tight tabular-nums">{value}</span>
        <span className="text-[12px] text-gray-500">{foot}</span>
      </span>
    </Tag>
  );
}
