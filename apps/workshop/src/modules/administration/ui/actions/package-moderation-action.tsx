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
import { useState } from 'react';

import {
  workshopPackageModerationHttpResponseSchemaV1,
} from '@/modules/moderation/domain';
import {
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageModerationMutation,
  canonicalizeAdministrationReason,
} from './commands';

export function PackageModerationAction({
  deletedAt,
  expectedUpdatedAt,
  packageRecordId,
}: Readonly<{
  deletedAt: string | null;
  expectedUpdatedAt: string;
  packageRecordId: string;
}>) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const action = deletedAt === null ? 'soft-delete' : 'restore';

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) setError(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const rawReason = new FormData(form).get('reason');
    if (typeof rawReason !== 'string') {
      setError('请填写操作原因。');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const mutation = buildPackageModerationMutation({
        action,
        deletedAt,
        expectedUpdatedAt,
        packageRecordId,
        reason: canonicalizeAdministrationReason(rawReason),
      });
      await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'soft-delete' ? '内容下架操作' : '内容恢复操作',
        responseSchema: workshopPackageModerationHttpResponseSchemaV1,
      });
      setOpen(false);
      router.refresh();
    } catch (mutationError) {
      const conflict = mutationError instanceof WorkshopMutationError
        && mutationError.status === 409;
      setError(conflict
        ? '页面状态已变化，正在刷新…'
        : mutationError instanceof WorkshopMutationError
          ? mutationError.message
          : '内容治理操作未完成，请检查原因格式后重试。');
      if (conflict) router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'soft-delete' ? 'destructive' : 'outline'}
      >
        {action === 'soft-delete' ? '下架…' : '恢复…'}
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent>
          <DialogTitle>
            {action === 'soft-delete' ? '下架公开内容' : '恢复公开内容'}
          </DialogTitle>
          <p className="c-admin-dialog__description">
            此操作只改变公开可见性，不会删除任何版本与文件；原因会写入不可变的治理审计记录。
          </p>
          <form
            aria-busy={pending || undefined}
            className="c-admin-dialog__form"
            onSubmit={(event) => { void submit(event); }}
          >
            <Field>
              <FieldLabel htmlFor={`package-reason-${packageRecordId}`}>
                {action === 'soft-delete' ? '下架原因' : '恢复原因'}
              </FieldLabel>
              <Textarea
                disabled={pending}
                id={`package-reason-${packageRecordId}`}
                maxLength={1000}
                name="reason"
                required
                rows={3}
              />
              <FieldDescription>
                提交时会核对页面读取时的内容状态；如果状态已被其他人改变，页面会刷新后请你重新确认。
              </FieldDescription>
            </Field>
            {error ? (
              <p aria-live="polite" className="c-admin-form__message c-admin-form__message--error">
                {error}
              </p>
            ) : null}
            <div className="c-admin-dialog__actions">
              <DialogClose asChild>
                <Button disabled={pending} type="button" variant="outline">取消</Button>
              </DialogClose>
              <Button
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
    </>
  );
}
