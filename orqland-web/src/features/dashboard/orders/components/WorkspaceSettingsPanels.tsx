'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorNote, Panel } from '@/components/ui/panel';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { graphqlClient } from '@/lib/graphqlClient';
import * as Q from '../graphql/orders.graphql';

type PrepTime = { listingId: string; title: string; imageUrl: string | null; preparationMinutes: number | null; effectiveMinutes: number };
type Admin = { userId: string; orqUserId: string; displayName: string; phone: string | null; role: 'OWNER' | 'ADMIN'; addedAt: string | null };

/** Default preparation time per product — Start Preparation pre-selects the longest one in the order. Sellers can change it there. */
export function PreparationTimesPanel({ orqspaceId }: { orqspaceId: string }) {
  const qc = useQueryClient();
  const key = ['orders', 'prep-times', orqspaceId];
  const list = useQuery({ queryKey: key, queryFn: async () => (await graphqlClient.request<{ orqspacePreparationTimes: PrepTime[] }>(Q.PREPARATION_TIMES_QUERY, { orqspaceId })).orqspacePreparationTimes });
  const save = useMutation({
    mutationFn: async (input: { listingId: string; preparationMinutes: number | null }) =>
      (await graphqlClient.request<{ setProductPreparationTime: PrepTime[] }>(Q.SET_PREPARATION_TIME, { input: { orqspaceId, ...input } })).setProductPreparationTime,
    onSuccess: (data) => qc.setQueryData(key, data),
  });
  return (
    <Panel title="Preparation time per product" description="Used as the default when you start preparing an order. Leave empty to use the workspace default.">
      {list.error && <ErrorNote message={gqlErrorMessage(list.error)} />}
      <ul className="divide-y divide-border">
        {(list.data ?? []).map((p) => (
          <li key={p.listingId} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0 truncate text-[13.5px] font-medium">{p.title}</span>
            <label className="flex shrink-0 items-center gap-2 text-[12.5px] text-muted-foreground">
              <span className="sr-only">Preparation minutes for {p.title}</span>
              <Input
                type="number"
                min={1}
                max={480}
                defaultValue={p.preparationMinutes ?? ''}
                placeholder={String(p.effectiveMinutes)}
                className="h-9 w-20 text-right tabular-nums"
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  const minutes = v === '' ? null : Math.round(Number(v));
                  if (minutes === p.preparationMinutes || (minutes !== null && (minutes < 1 || minutes > 480))) return;
                  save.mutate({ listingId: p.listingId, preparationMinutes: minutes });
                }}
              />
              min
            </label>
          </li>
        ))}
        {list.data?.length === 0 && <li className="py-3 text-[13px] text-muted-foreground">No products yet.</li>}
      </ul>
      {save.error && <ErrorNote message={gqlErrorMessage(save.error)} />}
    </Panel>
  );
}

/** Owner + delegated administrators. Admins manage orders, deliveries, bookings and rentals; only the owner changes this list. */
export function WorkspaceAdminsPanel({ orqspaceId }: { orqspaceId: string }) {
  const qc = useQueryClient();
  const key = ['orders', 'admins', orqspaceId];
  const [orqUserId, setOrqUserId] = useState('');
  const list = useQuery({ queryKey: key, queryFn: async () => (await graphqlClient.request<{ workspaceAdmins: Admin[] }>(Q.WORKSPACE_ADMINS_QUERY, { orqspaceId })).workspaceAdmins });
  const add = useMutation({
    mutationFn: async () => (await graphqlClient.request<{ addWorkspaceAdmin: Admin[] }>(Q.ADD_WORKSPACE_ADMIN, { input: { orqspaceId, orqUserId: orqUserId.trim() } })).addWorkspaceAdmin,
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      setOrqUserId('');
    },
  });
  const remove = useMutation({
    mutationFn: async (userId: string) => (await graphqlClient.request<{ removeWorkspaceAdmin: Admin[] }>(Q.REMOVE_WORKSPACE_ADMIN, { input: { orqspaceId, userId } })).removeWorkspaceAdmin,
    onSuccess: (data) => qc.setQueryData(key, data),
  });
  return (
    <Panel title="Workspace admins" description="People who can manage orders, deliveries, bookings and rentals for this workspace. Only the owner can add or remove admins.">
      {list.error && <ErrorNote message={gqlErrorMessage(list.error)} />}
      <ul className="divide-y divide-border">
        {(list.data ?? []).map((a) => (
          <li key={a.userId} className="flex items-center gap-3 py-2.5">
            <ShieldCheck aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{a.displayName}</span>
              <span className="block font-mono text-[11.5px] text-muted-foreground">
                {a.orqUserId} · {a.role === 'OWNER' ? 'Owner' : 'Admin'}
              </span>
            </span>
            {a.role === 'ADMIN' && (
              <Button variant="ghost" size="sm" aria-label={`Remove ${a.displayName}`} disabled={remove.isPending} onClick={() => remove.mutate(a.userId)}>
                <Trash2 className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (orqUserId.trim()) add.mutate();
        }}
      >
        <label htmlFor="admin-orq-id" className="sr-only">
          Orq ID
        </label>
        <Input id="admin-orq-id" value={orqUserId} onChange={(e) => setOrqUserId(e.target.value)} placeholder="Orq ID, e.g. ORQPRIYA0004" className="h-9 font-mono" />
        <Button type="submit" size="sm" disabled={add.isPending || !orqUserId.trim()}>
          <UserPlus className="size-4" /> Add admin
        </Button>
      </form>
      {(add.error || remove.error) && <ErrorNote message={gqlErrorMessage(add.error ?? remove.error)} />}
    </Panel>
  );
}
