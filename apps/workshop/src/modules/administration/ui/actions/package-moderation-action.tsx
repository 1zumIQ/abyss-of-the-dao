'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRouter } from 'next/navigation';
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

type ReusableMutationIdentity = Readonly<{
  fingerprint: string;
  mutationId: string;
}>;

export function PackageModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  packageId,
  packageRecordId,
}: Readonly<{
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  packageId: string;
  packageRecordId: string;
}>) {
  const router = useRouter();
  const pendingSubmission = useRef(false);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const action = availability === 'available' ? 'soft-delete' : 'restore';
  const reasonId = `package-reason-${packageRecordId}`;
  const reasonDescriptionId = `${reasonId}-description`;
  const reasonErrorId = `${reasonId}-error`;

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    if (next) setStatusMessage(null);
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
      setError('内容治理操作未完成，请检查原因格式后重试。');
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
    setStatusMessage(null);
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
      await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'soft-delete' ? '内容下架操作' : '内容恢复操作',
        responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
      });
      reusableIdentity.current = null;
      setOpen(false);
      setStatusMessage('状态已登记，公开目录待同步。');
      router.refresh();
    } catch (mutationError) {
      const conflict = mutationError instanceof WorkshopMutationError
        && mutationError.status === 409;
      const mutationIdConflict = mutationError instanceof WorkshopMutationError
        && mutationError.code === 'MUTATION_ID_CONFLICT';
      if (!(mutationError instanceof WorkshopMutationError && mutationError.outcomeUnknown)) {
        reusableIdentity.current = null;
      }
      setError(conflict
        ? mutationIdConflict
          ? '请求标识已被其他操作使用，请重新确认后再次提交。'
          : '页面状态已变化，请刷新后重新确认。'
        : mutationError instanceof WorkshopMutationError
          ? mutationError.message
          : '内容治理操作未完成，请检查原因格式后重试。');
      if (conflict) router.refresh();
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
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent>
          <DialogTitle>
            {action === 'soft-delete' ? '下架内容包' : '恢复内容包'}
          </DialogTitle>
          <p className="c-admin-dialog__description">
            此操作会登记内容包治理状态，不会删除任何版本与文件；公开目录会通过后续
            Registry 生成同步，原因会写入不可变审计记录。
          </p>
          <form
            aria-busy={pending || undefined}
            className="c-admin-dialog__form"
            onSubmit={(event) => { void submit(event); }}
          >
            <Field>
              <FieldLabel htmlFor={reasonId}>
                {action === 'soft-delete' ? '下架原因' : '恢复原因'}
              </FieldLabel>
              <Textarea
                aria-describedby={error
                  ? `${reasonDescriptionId} ${reasonErrorId}`
                  : reasonDescriptionId}
                aria-invalid={error ? true : undefined}
                disabled={pending}
                id={reasonId}
                maxLength={1000}
                name="reason"
                required
                rows={3}
              />
              <FieldDescription id={reasonDescriptionId}>
                提交时会核对页面读取时的内容状态；如果状态已被其他人改变，页面会刷新后请你重新确认。
              </FieldDescription>
              {error ? (
                <p
                  aria-live="polite"
                  className="c-admin-form__message c-admin-form__message--error"
                  id={reasonErrorId}
                >
                  {error}
                </p>
              ) : null}
            </Field>
            <div className="c-admin-dialog__actions">
              <DialogClose asChild>
                <Button disabled={pending} type="button" variant="outline">取消</Button>
              </DialogClose>
              <Button
                aria-label={`${action === 'soft-delete' ? '确认下架' : '确认恢复'} ${packageId}`}
                disabled={pending}
                type="submit"
                variant={action === 'soft-delete' ? 'destructive' : 'default'}
              >
                {pending
                  ? '正在提交…'
                  : action === 'soft-delete' ? '确认下架' : '确认恢复'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {statusMessage ? (
        <p
          aria-live="polite"
          className="c-admin-form__message c-admin-form__message--success"
        >
          {statusMessage}
        </p>
      ) : null}
    </>
  );
}
