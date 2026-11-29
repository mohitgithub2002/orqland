'use client';

import { PackageCheck, Undo2, UserRoundCheck } from 'lucide-react';
import { useState } from 'react';
import { ReasonDialog } from '@/features/dashboard/common/components/ReasonDialog';
import { formatKm, formatMoney, timeAgo } from '@/features/dashboard/common/utils/format';
import { gqlErrorMessage } from '@/features/dashboard/common/utils/gqlError';
import { DispatchDialog } from '@/features/dashboard/delivery/components/DispatchDialog';
import { CompleteSelfDeliveryDialog } from '@/features/dashboard/delivery/components/TaskActions';
import { useDeliveryAction } from '@/features/dashboard/delivery/hooks/useDelivery';
import { agentDistanceKm, hasActiveDelivery, isPickupOrder, travelMinutes } from '../../utils/order-display';
import { AssignDeliveryPartner, PartnerDetails } from './DeliveryPartner';
import { PickupVerifyDialog } from './PickupVerifyDialog';
import { ActionButton, InlineError, OrderCardFrame, StatusHeading, type ChipTone } from './parts';
import type { OrderCardProps } from './types';
import { useCardAction } from './useCardAction';

const PRE_PICKUP = ['PENDING_ASSIGNMENT', 'OFFERED', 'ACCEPTED', 'ARRIVING_AT_PICKUP'];

/**
 * Prepared and on its way: waiting for the partner, out for delivery (agent or own staff), recalled, or waiting for
 * the customer to collect. Only the workspace can stop a live delivery: "Cancel delivery" cancels it before pickup and
 * recalls the goods after pickup; once they are back the order is reassigned or cancelled with a reason the customer sees.
 */
export function OngoingCard({ order, orqspaceId, onOpen }: OrderCardProps) {
  const { run, pending, error } = useCardAction(order.id);
  const recall = useDeliveryAction('recall');
  const confirmReturned = useDeliveryAction('confirmReturned');
  const [dialog, setDialog] = useState<null | 'reassign' | 'complete' | 'fail' | 'recall' | 'cancel' | 'verify'>(null);
  const d = order.delivery;
  const active = hasActiveDelivery(order);
  const self = d?.mode === 'SELF';
  const codDue = order.paymentMethod === 'COD' && order.paymentStatus !== 'PAID';
  const close = () => setDialog(null);

  let tone: ChipTone = 'blue';
  let title = 'On the way';
  let sub = '';
  let body: React.ReactNode = null;
  let actions: React.ReactNode = null;

  if (order.orderStatus === 'DELIVERY_RECALLED') {
    const back = !!order.returnedToWorkspaceAt;
    tone = back ? 'amber' : 'red';
    title = back ? 'Returned to you' : 'Recalled';
    sub = back ? `Back ${timeAgo(order.returnedToWorkspaceAt)} · reassign or cancel` : `${d?.agent?.displayName ?? 'The agent'} is bringing it back`;
    body = (
      <>
        <Note tone="red">
          <span className="font-semibold">Delivery cancelled:</span> {order.recallReason ?? 'Recalled by the workspace'}
        </Note>
        {!back && <PartnerDetails order={order} onTrack={() => onOpen(order.id)} />}
      </>
    );
    actions = back ? (
      <>
        <ActionButton variant="decline" onClick={() => setDialog('cancel')}>
          Cancel order
        </ActionButton>
        <ActionButton disabled={pending} onClick={() => run('reopenOrderForFulfilment')}>
          Reassign
        </ActionButton>
      </>
    ) : (
      d && (
        <ActionButton variant="soft" disabled={confirmReturned.isPending} onClick={() => confirmReturned.mutate({ taskId: d.id })}>
          <Undo2 className="size-4" /> Received back
        </ActionButton>
      )
    );
  } else if (order.orderStatus === 'AWAITING_CUSTOMER_PICKUP') {
    tone = 'green';
    title = order.customerArrivedAt ? 'Customer is here' : 'Ready for collection';
    sub = order.customerArrivedAt ? `Arrived ${timeAgo(order.customerArrivedAt)}` : `Customer notified · ready ${timeAgo(order.readyAt)}`;
    body = (
      <>
        {order.customerArrivedAt && (
          <Note tone="green">
            <UserRoundCheck className="mr-1 inline size-4" aria-hidden />
            {order.buyerSnapshot.name} is at the shop to collect.
          </Note>
        )}
        <Note>{codDue ? `Collect ${formatMoney(order.totalAmount)} and verify the pickup code before handing over.` : 'Verify the pickup code or order number before handing over.'}</Note>
      </>
    );
    actions = (
      <>
        <ActionButton variant="soft" disabled={pending} onClick={() => run('reopenOrderForFulfilment')}>
          Change fulfilment
        </ActionButton>
        <ActionButton onClick={() => setDialog('verify')}>
          <PackageCheck className="size-4" /> Verify & hand over
        </ActionButton>
      </>
    );
  } else if (order.orderStatus === 'READY_FOR_FULFILMENT' && !active) {
    tone = 'green';
    title = 'Prepared';
    sub = `Ready ${timeAgo(order.readyAt)} · choose how it reaches the customer`;
    body = isPickupOrder(order) ? <Note>The customer asked to collect this order.</Note> : <AssignDeliveryPartner order={order} orqspaceId={orqspaceId} />;
    actions = (
      <ActionButton variant={isPickupOrder(order) ? 'ink' : 'soft'} disabled={pending} onClick={() => run('markOrderAwaitingPickup')}>
        {isPickupOrder(order) ? 'Ready for collection' : 'Customer pickup instead'}
      </ActionButton>
    );
  } else if (d && self) {
    // Own staff: keep it simple — the staff member's details and "Order Completed" (no live tracking).
    title = d.status === 'PENDING_ASSIGNMENT' ? 'Own staff assigned' : 'On the way';
    sub = d.status === 'PENDING_ASSIGNMENT' ? `${d.selfStaffName ?? 'Your staff'} will deliver` : `Own delivery · left ${timeAgo(d.pickedUpAt)}`;
    body = <PartnerDetails order={order} />;
    actions = <ActionButton onClick={() => setDialog('complete')}>Order Completed</ActionButton>;
  } else if (d) {
    const prePickup = PRE_PICKUP.includes(d.status);
    const km = agentDistanceKm(order, prePickup ? 'pickup' : 'dropoff');
    const eta = travelMinutes(km);
    title = prePickup ? (km !== null && km <= 0.1 ? 'Agent at the shop' : 'Waiting for agent') : 'On the way';
    tone = prePickup ? 'amber' : 'blue';
    sub = prePickup
      ? d.agent
        ? `${d.agent.displayName} is ${km !== null ? `${formatKm(km)} away` : 'on the way'} — hand over when they arrive`
        : 'Looking for an agent'
      : `Picked up ${timeAgo(d.pickedUpAt)}${eta ? ` · about ${eta} min to the customer` : ''}`;
    body = <PartnerDetails order={order} onTrack={() => onOpen(order.id)} />;
    actions = (
      <>
        {prePickup && (
          <ActionButton variant="soft" onClick={() => setDialog('reassign')}>
            Reassign
          </ActionButton>
        )}
        <ActionButton variant="decline" onClick={() => setDialog('recall')}>
          Cancel delivery
        </ActionButton>
        <ActionButton onClick={() => onOpen(order.id)}>Track</ActionButton>
      </>
    );
  }

  const deliveryError = recall.error ?? confirmReturned.error;
  return (
    <OrderCardFrame order={order} onOpen={onOpen} heading={<StatusHeading tone={tone} title={title} sub={sub} />} actions={actions}>
      {body}
      {self && d && d.status !== 'PENDING_ASSIGNMENT' && (
        <button type="button" onClick={() => setDialog('fail')} className="self-start text-[12px] text-red-600 underline-offset-2 hover:underline">
          Could not deliver
        </button>
      )}
      <InlineError message={dialog ? null : (error ?? (deliveryError ? gqlErrorMessage(deliveryError) : null))} />
      {dialog === 'reassign' && d && <DispatchDialog open onOpenChange={close} orqspaceId={orqspaceId} target={{ kind: 'reassign', taskId: d.id, taskNumber: d.taskNumber }} />}
      {dialog === 'complete' && d && <CompleteSelfDeliveryDialog task={d} onClose={close} />}
      {dialog === 'verify' && (
        <PickupVerifyDialog order={order} pending={pending} error={error} onClose={close} onConfirm={(input) => run('confirmCustomerPickup', input, close)} />
      )}
      {dialog === 'recall' && d && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && close()}
          title={PRE_PICKUP.includes(d.status) ? 'Cancel this delivery?' : 'Recall this delivery?'}
          description={
            PRE_PICKUP.includes(d.status)
              ? 'The agent is released. You can assign someone else or cancel the order.'
              : 'The agent is told to bring the order back. Once it is returned you can reassign it or cancel the order.'
          }
          confirmLabel={PRE_PICKUP.includes(d.status) ? 'Cancel delivery' : 'Recall delivery'}
          destructive
          pending={recall.isPending}
          error={recall.error ? gqlErrorMessage(recall.error) : null}
          onConfirm={(reason) => recall.mutate({ taskId: d.id, reason }, { onSuccess: close })}
        />
      )}
      {dialog === 'cancel' && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && close()}
          title="Cancel the order?"
          description="Write the reason in your own words — the customer sees it with the cancellation. Any online payment becomes a refund due."
          confirmLabel="Cancel order"
          destructive
          pending={pending}
          error={error}
          onConfirm={(reason) => run('cancelOrderByWorkspace', { reason }, close)}
        />
      )}
      {dialog === 'fail' && d && <FailSelfDelivery taskId={d.id} onClose={close} />}
    </OrderCardFrame>
  );
}

function FailSelfDelivery({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const selfUpdate = useDeliveryAction('selfUpdate');
  return (
    <ReasonDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Delivery failed?"
      description="The order moves to Support so you can try again or take it back."
      confirmLabel="Mark failed"
      destructive
      pending={selfUpdate.isPending}
      error={selfUpdate.error ? gqlErrorMessage(selfUpdate.error) : null}
      onConfirm={(reason) => selfUpdate.mutate({ taskId, step: 'FAILED', reason }, { onSuccess: onClose })}
    />
  );
}

function Note({ children, tone }: { children: React.ReactNode; tone?: 'red' | 'green' }) {
  const cls = tone === 'red' ? 'bg-red-50 text-red-800' : tone === 'green' ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-700';
  return <p className={`rounded-xl px-3 py-2.5 text-[12.5px] ${cls}`}>{children}</p>;
}
