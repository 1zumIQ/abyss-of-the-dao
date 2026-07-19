'use client';

import { Button } from '@daoyuan/ui/button';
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
import styles from '../administration.module.css';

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
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const action = deletedAt === null ? 'soft-delete' : 'restore';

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
      form.reset();
      router.refresh();
    } catch (mutationError) {
      const conflict = mutationError instanceof WorkshopMutationError
        && mutationError.status === 409;
      setError(mutationError instanceof WorkshopMutationError
        ? `${mutationError.message}${conflict ? ' 页面正在刷新，请基于最新状态重试。' : ''}`
        : '内容治理操作未完成，请检查原因格式后重试。');
      if (conflict) router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <details className={styles.cPackageModeration}>
      <summary>{action === 'soft-delete' ? '下架公开内容' : '恢复公开内容'}</summary>
      <form
        aria-busy={pending || undefined}
        className={styles.cAdministrationForm}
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
            操作使用当前删除状态做 CAS。下架只改变公开可见性，不删除 Release、artifact 或 Blob。
          </FieldDescription>
        </Field>
        <div className={styles.cAdministrationFormFooter}>
          <Button
            disabled={pending}
            type="submit"
            variant={action === 'soft-delete' ? 'destructive' : 'outline'}
          >
            {pending
              ? '正在提交…'
              : action === 'soft-delete' ? '确认下架' : '确认恢复'}
          </Button>
          {error ? <p aria-live="polite" className={styles.cAdministrationError}>{error}</p> : null}
        </div>
      </form>
    </details>
  );
}
