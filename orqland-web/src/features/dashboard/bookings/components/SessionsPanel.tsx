'use client';

import { CalendarPlus, Link2, Users, Video } from 'lucide-react';
import { useState } from 'react';
import { ReasonDialog } from '@/features/dashboard/common/components/ReasonDialog';
import { formatMoney } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { ActionButton, Chip, InlineError, type ChipTone } from '@/features/dashboard/orders/components/cards/parts';
import * as Q from '../graphql/bookings.graphql';
import { useBookingMutation, useServiceOfferings, useServiceSessions, useSessionActions } from '../hooks/useBookings';
import { SERVICE_TYPE_LABEL, type ServiceSession, type SessionStatus } from '../types/booking.types';

const TONE: Record<SessionStatus, ChipTone> = { DRAFT: 'gray', PUBLISHED: 'blue', PREPARING: 'amber', LIVE: 'green', COMPLETED: 'green', CANCELLED: 'red' };
const LABEL: Record<string, string> = {
  PUBLISH: 'Publish',
  START_PREPARATION: 'Start preparation',
  SEND_REMINDERS: 'Send reminders',
  START: 'Start',
  COMPLETE: 'Complete',
};
const ACTION: Record<string, Q.SessionActionName> = {
  PUBLISH: 'publishServiceSession',
  START_PREPARATION: 'startSessionPreparation',
  SEND_REMINDERS: 'sendSessionReminders',
  START: 'startServiceSession',
  COMPLETE: 'completeServiceSession',
};
const when = (v: string) => new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * Events, workshops and online sessions: Session created → Publish → Bookings received → Upcoming → Start preparation
 * → Send participant reminders (online: meeting link, mandatory one hour before) → Start → Complete.
 */
export function SessionsPanel({ orqspaceId }: { orqspaceId: string }) {
  const sessions = useServiceSessions(orqspaceId);
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]">
      <div className="space-y-3">
        {sessions.error && <InlineError message={gqlErrorMessage(sessions.error)} />}
        {sessions.data?.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-[13px] text-gray-500 shadow-sm">No sessions yet — create one on the right.</p>}
        {sessions.data?.map((s) => <SessionRow key={s.id} s={s} />)}
      </div>
      <NewSession orqspaceId={orqspaceId} />
    </div>
  );
}

function SessionRow({ s }: { s: ServiceSession }) {
  const action = useSessionActions();
  const [link, setLink] = useState(s.meetingLink ?? '');
  const [cancelOpen, setCancelOpen] = useState(false);
  const run = (name: Q.SessionActionName, input: Record<string, unknown> = {}) => action.mutate({ name, input: { sessionId: s.id, ...input } });
  const online = s.serviceType === 'ONLINE';
  return (
    <article aria-label={s.title} className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Chip tone={TONE[s.status]}>{s.status === 'LIVE' ? 'Live' : s.status.toLowerCase()}</Chip>
            <span className="text-[11.5px] font-medium text-gray-500">{SERVICE_TYPE_LABEL[s.serviceType]}</span>
          </div>
          <h3 className="mt-1 truncate text-[17px] font-bold">{s.title}</h3>
          <p className="text-[12.5px] text-gray-600">
            {when(s.startsAt)} – {new Date(s.endsAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
            {s.remainingMinutes !== null && ` · ${s.remainingMinutes} min left`}
          </p>
        </div>
        <div className="text-right text-[12.5px]">
          <p className="inline-flex items-center gap-1 font-semibold">
            <Users aria-hidden className="size-4" /> {s.booked}/{s.capacity}
          </p>
          <p className="text-gray-500">{formatMoney(s.seatPrice)} per seat</p>
        </div>
      </div>
      {online && (
        <div className={s.meetingLinkMissing ? 'mt-3 rounded-xl bg-red-50 p-3' : 'mt-3 rounded-xl bg-gray-100 p-3'}>
          <p className="flex items-center gap-1.5 text-[12px] font-semibold">
            <Video aria-hidden className="size-4" />
            {s.meetingLinkMissing
              ? `Meeting link required by ${s.meetingLinkDueAt ? when(s.meetingLinkDueAt) : 'one hour before start'}`
              : s.meetingLinkSentAt
                ? 'Meeting link sent to participants'
                : 'Meeting link added — sent with the reminders an hour before'}
          </p>
          {s.actions.includes('ADD_MEETING_LINK') && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (link.startsWith('https://')) run('setSessionMeetingLink', { meetingLink: link, send: false });
              }}
            >
              <label htmlFor={`link-${s.id}`} className="sr-only">
                Meeting link
              </label>
              <input id={`link-${s.id}`} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet…" className="h-9 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 text-[13px]" />
              <ActionButton type="submit" variant="soft" className="h-9" disabled={action.isPending || !link.startsWith('https://')}>
                <Link2 className="size-4" /> Save link
              </ActionButton>
            </form>
          )}
        </div>
      )}
      <InlineError message={action.error ? gqlErrorMessage(action.error) : null} />
      {s.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {s.actions.includes('CANCEL') && (
            <button type="button" onClick={() => setCancelOpen(true)} className="mr-auto text-[12px] text-red-600 hover:underline">
              Cancel session
            </button>
          )}
          {s.actions
            .filter((a) => ACTION[a])
            .map((a) => (
              <ActionButton key={a} variant={a === 'START' || a === 'COMPLETE' || a === 'PUBLISH' ? 'ink' : 'soft'} disabled={action.isPending} onClick={() => run(ACTION[a])}>
                {a === 'SEND_REMINDERS' && online ? 'Send link & reminders' : LABEL[a]}
              </ActionButton>
            ))}
        </div>
      )}
      {cancelOpen && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setCancelOpen(false)}
          title="Cancel this session?"
          description="Every participant's booking is cancelled with this reason."
          confirmLabel="Cancel session"
          destructive
          pending={action.isPending}
          error={action.error ? gqlErrorMessage(action.error) : null}
          onConfirm={(reason) => action.mutate({ name: 'cancelServiceSession', input: { sessionId: s.id, reason } }, { onSuccess: () => setCancelOpen(false) })}
        />
      )}
    </article>
  );
}

function NewSession({ orqspaceId }: { orqspaceId: string }) {
  const offerings = useServiceOfferings(orqspaceId);
  const sessionServices = (offerings.data ?? []).filter((o) => o.configured && ['EVENT', 'WORKSHOP', 'ONLINE'].includes(o.serviceType));
  const create = useBookingMutation(Q.CREATE_SESSION, 'createServiceSession');
  const [form, setForm] = useState({ listingId: '', start: '', end: '', capacity: '20', link: '' });
  const listingId = form.listingId || sessionServices[0]?.listingId || '';
  return (
    <form
      className="h-fit space-y-3 rounded-2xl bg-white p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({
          listingId,
          startsAt: new Date(form.start).toISOString(),
          endsAt: new Date(form.end).toISOString(),
          capacity: Number(form.capacity),
          meetingLink: form.link || undefined,
        });
      }}
    >
      <h2 className="flex items-center gap-2 text-[15px] font-bold">
        <CalendarPlus aria-hidden className="size-4" /> New session
      </h2>
      {sessionServices.length === 0 ? (
        <p className="text-[12.5px] text-gray-500">Set up a service as Event, Workshop or Online in Service set-up first.</p>
      ) : (
        <>
          <Field label="Service">
            <select value={listingId} onChange={(e) => setForm({ ...form, listingId: e.target.value })} className="h-10 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-[13px]">
              {sessionServices.map((o) => (
                <option key={o.listingId} value={o.listingId}>
                  {o.title} · {SERVICE_TYPE_LABEL[o.serviceType]}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Starts">
              <input type="datetime-local" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className="h-10 w-full rounded-lg border border-gray-300 px-2 text-[12.5px]" />
            </Field>
            <Field label="Ends">
              <input type="datetime-local" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className="h-10 w-full rounded-lg border border-gray-300 px-2 text-[12.5px]" />
            </Field>
          </div>
          <Field label="Seats">
            <input type="number" min={1} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className="h-10 w-full rounded-lg border border-gray-300 px-2.5 text-[13px]" />
          </Field>
          {sessionServices.find((o) => o.listingId === listingId)?.serviceType === 'ONLINE' && (
            <Field label="Meeting link (can be added later — required 1 h before)">
              <input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="https://" className="h-10 w-full rounded-lg border border-gray-300 px-2.5 text-[13px]" />
            </Field>
          )}
          <InlineError message={create.error ? gqlErrorMessage(create.error) : null} />
          <ActionButton type="submit" className="w-full" disabled={create.isPending || !form.start || !form.end}>
            Create session (draft)
          </ActionButton>
        </>
      )}
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[11.5px] font-medium text-gray-500">
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}
