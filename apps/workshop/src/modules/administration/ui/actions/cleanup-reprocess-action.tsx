'use client';

import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  cleanupReprocessCommandCodec,
  WorkshopCleanupAdministrationSchemaVersion,
  workshopCleanupReprocessResultSchema,
} from '@/modules/administration/domain';
import {
  HighRiskConfirmDialog,
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

const cleanupReprocessUiResponseSchema = z.object({
  schemaVersion: z.literal(WorkshopCleanupAdministrationSchemaVersion),
  data: z.object({ result: workshopCleanupReprocessResultSchema }),
});

const resultMessages = Object.freeze({
  completed: '该清理任务已经完成。',
  already_scheduled: '该清理任务已经重新安排。',
  reprocessing_scheduled: '已安排重新处理。',
});

export function CleanupReprocessAction({
  disabled = false,
  onReadModelChanged,
  pathname,
  scheduling,
  targetLabel,
}: Readonly<{
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  scheduling: boolean;
  targetLabel: string;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const clientRequestId = useRef<string | null>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }
  const [pending, setPending] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function reprocess(): Promise<void> {
    if (disabled || scheduling || committed || submitting.current) return;
    submitting.current = true;
    clientRequestId.current ??= uuidV7();
    setPending(true);
    setMessage(null);
    try {
      const response = await sendWorkshopMutation({
        pathname,
        body: cleanupReprocessCommandCodec.encode({
          clientRequestId: clientRequestId.current,
        }),
        responseSchema: cleanupReprocessUiResponseSchema,
        operationLabel: '清理重新处理',
      });
      setCommitted(true);
      const committedMessage = resultMessages[response.data.result];
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setMessage(refreshed
        ? committedMessage
        : `${committedMessage} 最新状态读取失败，请只重新读取页面。`);
    } catch (error) {
      if (!(error instanceof WorkshopMutationError && error.outcomeUnknown)) {
        clientRequestId.current = null;
        await refreshWorkshopProjection(onReadModelChanged);
      }
      setMessage(presentWorkshopMutationFailure(
        error,
        '重新处理未登记，请重新读取状态后再试。',
      ));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const unavailable = disabled || scheduling || committed;
  return (
    <div className="c-review-actions">
      <Button
        disabled={unavailable || pending}
        onClick={() => setConfirmationOpen(true)}
        ref={trigger}
        type="button"
        variant="outline"
      >
        {scheduling ? '正在安排' : pending ? '正在安排…' : committed ? '已登记' : '重新处理'}
      </Button>
      {message ? <p aria-live="polite" className="c-review-message">{message}</p> : null}
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
        onConfirm={() => {
          if (unavailable) return;
          setConfirmationOpen(false);
          void reprocess();
        }}
        onOpenChange={(open) => {
          if (unavailable) {
            setConfirmationOpen(false);
            return;
          }
          if (!pending) setConfirmationOpen(open);
        }}
        open={!unavailable && confirmationOpen}
        policy={{
          title: '重新处理清理任务？',
          confirmLabel: '确认重新处理',
          targetLabel,
          consequence: '系统会重新核对当前任务，并在仍需处理时登记一次新的后台清理',
          irreversibility: '成功登记会写入永久安全审计；不会直接修改业务状态或删除资源',
        }}
      />
    </div>
  );
}
