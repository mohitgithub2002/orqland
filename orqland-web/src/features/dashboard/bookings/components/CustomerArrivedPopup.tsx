'use client';

import { UserRoundCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ActionButton, InlineError } from '@/features/dashboard/orders/components/cards/parts';
import { useOrqspaceBookings } from '../hooks/useBookings';
import type { Booking } from '../types/booking.types';
import { useRun } from './BookingCards';

const SEEN_KEY = 'orqland.bookings.arrivalsSeen';
const WAITING = ['CONFIRMED', 'PREPARING', 'READY'];

function readSeen(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function writeSeen(ids: string[]) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify(ids.slice(-200)));
  } catch {
    /* storage unavailable: the popup may show again after a reload */
  }
}

/**
 * "Customer arrived" is not a button for the workspace: when a customer taps "I'm here", a popup tells the workspace
 * (product feedback, Dec 2026). It watches today's and ongoing bookings, which refresh in real time.
 */
export function CustomerArrivedPopup({ orqspaceId }: { orqspaceId: string }) {
  const today = useOrqspaceBookings(orqspaceId, 'TODAY', 1, 50);
  const ongoing = useOrqspaceBookings(orqspaceId, 'ONGOING', 1, 50);
  const [seen, setSeen] = useState<string[]>([]);
  useEffect(() => setSeen(readSeen()), []);

  const arrived = useMemo(
    () =>
      [...(today.data?.items ?? []), ...(ongoing.data?.items ?? [])]
        .filter((b) => b.customerArrivedAt && WAITING.includes(b.status) && !seen.includes(b.id))
        .sort((a, b) => a.customerArrivedAt!.localeCompare(b.customerArrivedAt!)),
    [today.data, ongoing.data, seen],
  );
  const current = arrived[0];
  if (!current) return null;
  const dismiss = () => {
    const next = [...seen, current.id];
    setSeen(next);
    writeSeen(next);
  };
  return <ArrivalDialog key={current.id} b={current} more={arrived.length - 1} onDone={dismiss} />;
}

function ArrivalDialog({ b, more, onDone }: { b: Booking; more: number; onDone: () => void }) {
  const { run, pending, error } = useRun(b.id);
  const canStart = b.nextStep === 'IN_PROGRESS';
  const seats = b.serviceType === 'DINE_IN';
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserRoundCheck aria-hidden className="size-5 text-green-600" /> {b.customerSnapshot.name} has arrived
          </DialogTitle>
          <DialogDescription>
            {b.title} · booking #{b.bookingNumber.slice(-6)} · {b.guests} {seats ? (b.guests === 1 ? 'seat' : 'seats') : b.guests === 1 ? 'person' : 'people'}
            {more > 0 ? ` · ${more} more waiting` : ''}
          </DialogDescription>
        </DialogHeader>
        <InlineError message={error} />
        <DialogFooter>
          <ActionButton variant="soft" onClick={onDone}>
            OK
          </ActionButton>
          {canStart && (
            <ActionButton disabled={pending} onClick={() => run('startBookingService', {}, onDone)}>
              {b.nextStepLabel ?? 'Start service'}
            </ActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
