'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Order } from '../../types/order.types';
import { ActionButton, InlineError } from './parts';

/** "Pickup verification": the customer's 4-digit pickup code, or the order number they read out. */
export function PickupVerifyDialog({ order, pending, error, onConfirm, onClose }: { order: Order; pending: boolean; error: string | null; onConfirm: (input: { code?: string; orderReference?: string }) => void; onClose: () => void }) {
  const [by, setBy] = useState<'code' | 'reference'>('code');
  const [value, setValue] = useState('');
  const valid = by === 'code' ? /^\d{4}$/.test(value) : value.trim().length >= 4;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onConfirm(by === 'code' ? { code: value } : { orderReference: value.trim() });
          }}
          className="grid gap-4"
          noValidate
        >
          <DialogHeader>
            <DialogTitle>Hand over {order.orderNumber}</DialogTitle>
            <DialogDescription>Ask {order.buyerSnapshot.name} for the 4-digit pickup code shown in their order, or their order number.</DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="Verify with" className="inline-flex self-start rounded-lg bg-gray-100 p-0.5 text-[12.5px] font-semibold">
            {(['code', 'reference'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={by === k}
                onClick={() => {
                  setBy(k);
                  setValue('');
                }}
                className={by === k ? 'rounded-md bg-white px-3 py-1 shadow-sm' : 'rounded-md px-3 py-1 text-gray-600'}
              >
                {k === 'code' ? 'Pickup code' : 'Order number'}
              </button>
            ))}
          </div>
          <label className="grid gap-1 text-[12px] font-medium text-gray-600">
            {by === 'code' ? 'Pickup code' : 'Order number'}
            <input
              autoFocus
              value={value}
              onChange={(e) => setValue(by === 'code' ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value)}
              inputMode={by === 'code' ? 'numeric' : 'text'}
              autoComplete="off"
              placeholder={by === 'code' ? '••••' : 'ORD-…'}
              className={by === 'code' ? 'h-12 rounded-lg border border-gray-300 px-3 text-center font-mono text-[22px] tracking-[0.5em]' : 'h-11 rounded-lg border border-gray-300 px-3 font-mono text-[14px]'}
            />
          </label>
          <InlineError message={error} />
          <DialogFooter>
            <ActionButton variant="soft" onClick={onClose}>
              Back
            </ActionButton>
            <ActionButton type="submit" disabled={!valid || pending}>
              {pending ? 'Verifying…' : 'Verify & hand over'}
            </ActionButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
