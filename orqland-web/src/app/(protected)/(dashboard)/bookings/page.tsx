import { Suspense } from 'react';
import { BookingsPage } from '@/features/dashboard/bookings/components/BookingsPage';

export const metadata = { title: 'Bookings · Orqland' };

export default function Page() {
  return (
    <Suspense>
      <BookingsPage />
    </Suspense>
  );
}
