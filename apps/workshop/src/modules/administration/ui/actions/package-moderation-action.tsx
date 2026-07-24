'use client';

import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPackageModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageModerationMutation,
  canonicalizeAdministrationReason,
} from './commands';
import {
  ModerationActionNotice,
  type ModerationActionNoticeState,
} from './moderation-action-notice';
import {
  assertModerationMutationOutcome,
  WORKSHOP_MUTATION_OUTCOME_MISMATCH,
} from './moderation-mutation-outcome';
import { ModerationReasonDialog } from './moderation-reason-dialog';

type ReusableMutationIdentity = Readonly<{
  fingerprint: string;
  mutationId: string;
}>;

export function PackageModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  onReadModelChanged,
  packageId,
  packageRecordId,
}: Readonly<{
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
}>) {
  const pendingSubmission = useRef(false);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);
  const action = availability === 'available' ? 'soft-delete' : 'restore';
  const reasonId = `package-reason-${packageRecordId}`;

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingSubmission.current) return;
    const form = event.currentTarget;
    const rawReason = new FormData(form).get('reason');
    if (typeof rawReason !== 'string') {
      setError('请填写操作原因。');
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      setError('内容状态修改失败，请检查原因后重试。');
      return;
    }
    const fingerprint = JSON.stringify({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageId,
      reason,
    });
    if (reusableIdentity.current?.fingerprint !== fingerprint) {
      reusableIdentity.current = { fingerprint, mutationId: uuidV7() };
    }

    pendingSubmission.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const mutation = buildPackageModerationMutation({
        action,
        availability,
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageRecordId,
        reason,
      });
      const response = await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'soft-delete' ? '内容下架操作' : '内容恢复操作',
        responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
      });
      assertModerationMutationOutcome({
        availability: action === 'soft-delete' ? 'withdrawn' : 'available',
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageId,
        packageRecordId,
      }, {
        ...response.data.state,
        changed: response.data.changed,
        mutationId: response.data.mutationId,
      });
      reusableIdentity.current = null;
      setOpen(false);
      setNotice({ message: '状态已登记，公开目录待同步。', tone: 'success' });
      await onReadModelChanged?.();
    } catch (mutationError) {
      const conflict = mutationError instanceof WorkshopMutationError
        && mutationError.status === 409;
      const mutationIdConflict = mutationError instanceof WorkshopMutationError
        && mutationError.code === 'MUTATION_ID_CONFLICT';
      const outcomeMismatch = mutationError instanceof WorkshopMutationError
        && mutationError.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH;
      if (!(mutationError instanceof WorkshopMutationError && mutationError.outcomeUnknown)) {
        reusableIdentity.current = null;
      }
      if (conflict || outcomeMismatch) {
        setOpen(false);
        setError(null);
        setNotice({
          message: outcomeMismatch
            ? mutationError.message
            : mutationIdConflict
              ? '请求标识已被其他操作使用，请重新确认后再次提交。'
              : '页面状态已变化，请刷新后重新确认。',
          tone: 'error',
        });
        await onReadModelChanged?.();
      } else {
        setError(mutationError instanceof WorkshopMutationError
          ? mutationError.message
          : '内容状态修改失败，请检查原因后重试。');
      }
    } finally {
      pendingSubmission.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Button
        aria-label={`${action === 'soft-delete' ? '下架' : '恢复'} ${packageId}`}
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'soft-delete' ? 'destructive' : 'outline'}
      >
        {action === 'soft-delete' ? '下架…' : '恢复…'}
      </Button>
      <ModerationReasonDialog
        confirmLabel={action === 'soft-delete' ? '确认下架' : '确认恢复'}
        confirmVariant={action === 'soft-delete' ? 'destructive' : 'default'}
        description="此操作只会修改内容包是否公开，不会删除任何版本或文件。公开目录会随后同步，操作原因会保存在记录中。"
        error={error}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={open}
        pending={pending}
        pendingLabel="正在提交…"
        reasonDescription="提交时会核对页面读取时的内容状态；如果状态已被其他人改变，页面会刷新后请你重新确认。"
        reasonId={reasonId}
        reasonLabel={action === 'soft-delete' ? '下架原因' : '恢复原因'}
        targetLabel={packageId}
        title={action === 'soft-delete' ? '下架内容包' : '恢复内容包'}
      />
      <ModerationActionNotice notice={notice} />
    </>
  );
}
