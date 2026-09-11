'use client';

import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageReleaseModerationMutation,
  canonicalizeAdministrationReason,
} from './commands';
import { administrationConflictPresentation } from './administration-conflict-presentation';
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

export function ReleaseModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  disabled = false,
  onReadModelChanged,
  packageId,
  packageRecordId,
  releaseId,
  version,
}: Readonly<{
  availability: 'available' | 'yanked';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  releaseId: string;
  version: string;
}>) {
  const pendingSubmission = useRef(false);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);
  const action = availability === 'available' ? 'yank' : 'restore';
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${packageId} v${version}`;

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pendingSubmission.current) return;
    const rawReason = new FormData(event.currentTarget).get('reason');
    if (typeof rawReason !== 'string') {
      setError('请填写操作原因。');
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      setError('版本状态修改失败，请检查原因后重试。');
      return;
    }
    const fingerprint = JSON.stringify({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageRecordId,
      releaseId,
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
      const mutation = buildPackageReleaseModerationMutation({
        action,
        availability,
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageRecordId,
        releaseId,
        reason,
      });
      const response = await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'yank' ? '撤下版本' : '恢复版本',
        responseSchema:
          workshopPackageReleaseModerationHttpResponseCodec.decodedSchema,
      });
      assertModerationMutationOutcome({
        availability: action === 'yank' ? 'yanked' : 'available',
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageId,
        packageRecordId,
        releaseId,
      }, {
        ...response.data.state,
        changed: response.data.changed,
        mutationId: response.data.mutationId,
      });
      reusableIdentity.current = null;
      setOpen(false);
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setNotice(refreshed
        ? {
            message: '版本状态已保存，公开目录稍后同步。',
            tone: 'success',
          }
        : {
            message: '版本状态已保存，但最新管理数据读取失败。请重新读取后确认同步状态。',
            tone: 'error',
          });
    } catch (mutationError) {
      const conflict = administrationConflictPresentation(mutationError);
      const outcomeMismatch = mutationError instanceof WorkshopMutationError
        && mutationError.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH;
      if (!(mutationError instanceof WorkshopMutationError && mutationError.outcomeUnknown)) {
        reusableIdentity.current = null;
      }
      if (conflict !== null || outcomeMismatch) {
        setOpen(false);
        setError(null);
        setNotice({
          message: outcomeMismatch
            ? mutationError.message
            : conflict!.message,
          tone: 'error',
        });
        await refreshWorkshopProjection(onReadModelChanged);
      } else {
        setError(presentWorkshopMutationFailure(
          mutationError,
          '版本状态修改失败，请检查原因后重试。',
        ));
      }
    } finally {
      pendingSubmission.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Button
        aria-label={`${action === 'yank' ? '撤下' : '恢复'} ${targetLabel}`}
        disabled={disabled}
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'yank' ? 'destructive' : 'outline'}
      >
        {action === 'yank' ? '撤下…' : '恢复…'}
      </Button>
      <ModerationReasonDialog
        confirmLabel={action === 'yank' ? '确认撤下' : '确认恢复'}
        confirmVariant={action === 'yank' ? 'destructive' : 'default'}
        description="此操作只会修改这个版本是否公开，不会删除版本或文件；即使内容包已下架，也可以单独调整这个版本。操作原因会保存在记录中。"
        error={error}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={!disabled && open}
        pending={pending}
        pendingLabel="正在提交…"
        reasonDescription="提交时会确认当前版本状态没有变化；如果已变化，请刷新后再试。"
        reasonId={reasonId}
        reasonLabel={action === 'yank' ? '撤下原因' : '恢复原因'}
        targetLabel={targetLabel}
        title={action === 'yank' ? '撤下版本' : '恢复版本'}
      />
      <ModerationActionNotice notice={notice} />
    </>
  );
}
