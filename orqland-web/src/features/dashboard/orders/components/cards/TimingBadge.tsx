'use client';

import { Clock, TriangleAlert } from 'lucide-react';
import { useNow } from '@/features/dashboard/common/hooks/useNow';
import { cn } from '@/lib/utils';
import type { Order } from '../../types/order.types';
import { formatDuration, formatWhen, isPickupOrder, orderTimingNow } from '../../utils/order-display';

/**
 * Remaining time on every active order card, or "Delayed by X minutes" in red once the promised time has passed
 * (kept up to date every 30 s until completion). The promise is set at Start Preparation, or is the scheduled time.
 */
export function TimingBadge({ order, className }: { order: Order; className?: string }) {
  const now = useNow(30_000);
  const t = orderTimingNow(order, now);
  if (t.target === null) return null;
  const what = isPickupOrder(order) ? 'Ready by' : order.scheduledFor ? 'Due' : 'Delivery by';
  if (t.delay > 0) {
    return (
      <p role="status" className={cn('inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2 py-1 text-[12px] font-semibold text-red-600', className)}>
        <TriangleAlert aria-hidden className="size-3.5" />
        {t.done ? `Was delayed by ${formatDuration(t.delay)}` : `Delayed by ${formatDuration(t.delay)}`}
      </p>
    );
  }
  if (t.remaining === null) return null;
  return (
    <p className={cn('inline-flex items-center gap-1.5 rounded-md bg-gray-100 px-2 py-1 text-[12px] font-semibold text-gray-800', className)}>
      <Clock aria-hidden className="size-3.5" />
      {formatDuration(t.remaining)} left
      <span className="font-normal text-gray-500">· {what} {formatWhen(new Date(t.target).toISOString(), order.timezone).split(' at ')[1]}</span>
    </p>
  );
}
