'use client';

import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageReleaseModerationMutation,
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

export function ReleaseModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  packageId,
  packageRecordId,
  releaseId,
  version,
}: Readonly<{
  availability: 'available' | 'yanked';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  packageId: string;
  packageRecordId: string;
  releaseId: string;
  version: string;
}>) {
  const router = useRouter();
  const pendingSubmission = useRef(false);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);
  const action = availability === 'available' ? 'yank' : 'restore';
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${packageId} v${version}`;

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingSubmission.current) return;
    const rawReason = new FormData(event.currentTarget).get('reason');
    if (typeof rawReason !== 'string') {
      setError('请填写操作原因。');
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      setError('Release 治理操作未完成，请检查原因格式后重试。');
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
        operationLabel: action === 'yank' ? 'Release 撤下操作' : 'Release 恢复操作',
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
      setNotice({
        message: 'Release 状态已登记，公开目录待同步。',
        tone: 'success',
      });
      router.refresh();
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
              : '页面中的 Release 状态已变化，请刷新后重新确认。',
          tone: 'error',
        });
        router.refresh();
      } else {
        setError(mutationError instanceof WorkshopMutationError
          ? mutationError.message
          : 'Release 治理操作未完成，请检查原因格式后重试。');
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
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'yank' ? 'destructive' : 'outline'}
      >
        {action === 'yank' ? '撤下…' : '恢复…'}
      </Button>
      <ModerationReasonDialog
        confirmLabel={action === 'yank' ? '确认撤下' : '确认恢复'}
        confirmVariant={action === 'yank' ? 'destructive' : 'default'}
        description="此操作只改变精确 Release 的公开可用性，不会删除版本或制品；即使内容包已下架，仍可独立治理该版本。原因会写入不可变审计记录。"
        error={error}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={open}
        pending={pending}
        pendingLabel="正在提交…"
        reasonDescription="提交时会核对页面读取时的 Release 修订号与更新时间；冲突时需刷新后重新确认。"
        reasonId={reasonId}
        reasonLabel={action === 'yank' ? '撤下原因' : '恢复原因'}
        targetLabel={targetLabel}
        title={action === 'yank' ? '撤下 Release' : '恢复 Release'}
      />
      <ModerationActionNotice notice={notice} />
    </>
  );
}
