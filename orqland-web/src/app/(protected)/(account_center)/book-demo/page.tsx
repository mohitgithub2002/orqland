// [HOST SHIM] Harness-only stand-in for your service / rental listing page — do not copy.
// In the main app, open <BookServiceSheet orqspaceId={listing.orqspaceId} /> from the listing's "Book" / "Rent" button.
'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { BookServiceSheet } from '@/features/myBookings/components/BookServiceSheet';

const DEMO_ORQSPACE = '00000000-0000-4000-8000-0000000000a1';

export default function BookDemo() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-semibold">Sj softwares — services & rentals (demo)</h1>
      <p className="text-sm text-muted-foreground">Book a service slot, request a time, book a session seat or rent an item.</p>
      <Button onClick={() => setOpen(true)}>Book or rent</Button>
      <BookServiceSheet open={open} onOpenChange={setOpen} orqspaceId={DEMO_ORQSPACE} onBooked={() => router.push('/my-bookings')} />
    </div>
  );
}
