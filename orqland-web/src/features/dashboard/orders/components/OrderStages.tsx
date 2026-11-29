'use client';

import { Check, Circle, CircleDot } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Order } from '../types/order.types';
import { DELIVERY_TYPE_LABEL, formatWhen } from '../utils/order-display';

/** Lifecycle for the order's delivery type (Order lifecycle PDF A–D) with the time each stage was reached. */
export function OrderStages({ order }: { order: Order }) {
  const stages = order.stages ?? [];
  return (
    <section aria-labelledby={`stages-${order.id}`} className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 id={`stages-${order.id}`} className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        {DELIVERY_TYPE_LABEL[order.deliveryType]} · lifecycle
      </h3>
      <ol className="mt-3 space-y-0">
        {stages.map((s, i) => (
          <li key={s.key} className="relative flex gap-3 pb-3 last:pb-0">
            {i < stages.length - 1 && <span aria-hidden className={cn('absolute left-[9px] top-5 h-[calc(100%-12px)] w-px', s.state === 'DONE' ? 'bg-gray-950' : 'bg-gray-200')} />}
            <span aria-hidden className="relative z-10 mt-0.5">
              {s.state === 'DONE' ? (
                <span className="flex size-[19px] items-center justify-center rounded-full bg-gray-950 text-white">
                  <Check className="size-3" />
                </span>
              ) : s.state === 'CURRENT' ? (
                <CircleDot className="size-[19px] text-sky-600" />
              ) : (
                <Circle className="size-[19px] text-gray-300" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn('flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] font-semibold', s.state === 'PENDING' ? 'text-gray-400' : 'text-gray-950', s.key.endsWith('CANCELLED') || s.key === 'DELIVERY_RECALLED' ? 'text-red-600' : '')}>
                {s.label}
                {s.at && <span className="text-[11.5px] font-normal tabular-nums text-gray-500">{formatWhen(s.at, order.timezone)}</span>}
              </span>
              {s.description && s.state !== 'PENDING' && <span className="block text-[12px] text-gray-500">{s.description}</span>}
              {s.state === 'CURRENT' && <span className="mt-0.5 inline-block rounded bg-sky-100 px-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-sky-800">Now</span>}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[11px] text-gray-400">Times in {order.timezone.replace('_', ' ')}</p>
    </section>
  );
}

/** Total fulfilment time fixed at Start Preparation: preparation + assignment + handover + travel (Mapbox). */
export function FulfilmentEstimateBlock({ order }: { order: Order }) {
  const e = order.fulfilmentEstimate!;
  const parts: [string, number][] = [
    ['Preparation', e.preparationMinutes],
    ['Partner assignment', e.assignmentMinutes],
    ['Collection / handover', e.handoverMinutes],
    [`Travel${e.distanceKm !== null ? ` · ${e.distanceKm.toFixed(1)} km` : ''}`, e.travelMinutes],
  ];
  return (
    <section aria-labelledby={`estimate-${order.id}`} className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 id={`estimate-${order.id}`} className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        Total fulfilment time
      </h3>
      <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
        {parts.map(([label, m], i) => (m > 0 ? <span key={label} style={{ width: `${(m / e.totalMinutes) * 100}%` }} className={['bg-amber-400', 'bg-sky-400', 'bg-violet-400', 'bg-gray-900'][i]} /> : null))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px] sm:grid-cols-4">
        {parts.map(([label, m]) => (
          <div key={label} className={m === 0 ? 'text-gray-400' : undefined}>
            <dt className="text-gray-500">{label}</dt>
            <dd className="font-semibold tabular-nums">{m} min</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[12px] text-gray-600">
        <span className="font-semibold text-gray-950">{e.totalMinutes} min</span>
        {order.expectedCompletionAt && <> · promised for {formatWhen(order.expectedCompletionAt, order.timezone).split(' at ')[1]}</>}
        {e.routeSource === 'NONE' ? ' · pickup: no delivery time' : e.routeSource === 'MAPBOX' ? ' · route by Mapbox' : ' · straight-line estimate (set MAPBOX_ACCESS_TOKEN for road routes)'}
      </p>
    </section>
  );
}
