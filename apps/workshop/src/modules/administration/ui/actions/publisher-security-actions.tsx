'use client';

import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPublisherAdminMutationResponseSchemaV1,
  type WorkshopPublisherDetailReadModelV1,
} from '@/modules/identity/domain';
import {
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPublisherAdministrationMutation,
  canonicalizeAdministrationReason,
  publisherAdministrationOperationSchema,
} from './commands';

type ReusableMutationIdentity = Readonly<{
  fingerprint: string;
  mutationId: string;
}>;

export function PublisherSecurityActions({
  onReadModelChanged,
  publisher,
}: Readonly<{
  onReadModelChanged?: () => void | Promise<unknown>;
  publisher: Pick<
    WorkshopPublisherDetailReadModelV1,
    'publisherId' | 'roles' | 'securityRevision' | 'status'
  >;
}>) {
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<Readonly<{
    kind: 'error' | 'success';
    text: string;
  }> | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const operation = publisherAdministrationOperationSchema.safeParse(
      formData.get('operation'),
    );
    const rawReason = formData.get('reason');
    if (!operation.success || typeof rawReason !== 'string') {
      setMessage({ kind: 'error', text: '请选择有效操作并填写原因。' });
      return;
    }

    const reason = canonicalizeAdministrationReason(rawReason);
    const fingerprint = JSON.stringify({
      operation: operation.data,
      publisherId: publisher.publisherId,
      reason,
      revision: publisher.securityRevision,
      roles: publisher.roles,
      status: publisher.status,
    });
    if (reusableIdentity.current?.fingerprint !== fingerprint) {
      reusableIdentity.current = { fingerprint, mutationId: uuidV7() };
    }

    setPending(true);
    setMessage(null);
    try {
      const mutation = buildPublisherAdministrationMutation({
        mutationId: reusableIdentity.current.mutationId,
        operation: operation.data,
        publisher,
        reason,
      });
      await sendWorkshopMutation({
        ...mutation,
        operationLabel: '发布者状态或权限调整',
        responseSchema: workshopPublisherAdminMutationResponseSchemaV1,
      });
      reusableIdentity.current = null;
      form.reset();
      setMessage({ kind: 'success', text: '操作已记录，正在刷新当前状态。' });
      await onReadModelChanged?.();
    } catch (error) {
      const conflict = error instanceof WorkshopMutationError && error.status === 409;
      setMessage({
        kind: 'error',
        text: conflict
          ? '页面状态已变化，正在刷新…'
          : error instanceof WorkshopMutationError
            ? error.message
            : '操作未完成，请检查原因后重试。',
      });
      if (conflict) await onReadModelChanged?.();
    } finally {
      setPending(false);
    }
  }

  const hasModerator = publisher.roles.includes('moderator');
  const hasAdmin = publisher.roles.includes('admin');

  return (
    <form
      aria-busy={pending || undefined}
      className="c-admin-form"
      onSubmit={(event) => { void submit(event); }}
    >
      <Field>
        <FieldLabel htmlFor="publisher-administration-operation">要执行的操作</FieldLabel>
        <NativeSelect
          defaultValue={publisher.status === 'active' ? 'status:ban' : 'status:unban'}
          disabled={pending}
          id="publisher-administration-operation"
          name="operation"
        >
          <NativeSelectOption value={publisher.status === 'active' ? 'status:ban' : 'status:unban'}>
            {publisher.status === 'active' ? '封禁发布者' : '解除发布者封禁'}
          </NativeSelectOption>
          <NativeSelectOption value={hasModerator ? 'role:revoke:moderator' : 'role:grant:moderator'}>
            {hasModerator ? '撤销审核员角色' : '授予审核员角色'}
          </NativeSelectOption>
          <NativeSelectOption value={hasAdmin ? 'role:revoke:admin' : 'role:grant:admin'}>
            {hasAdmin ? '撤销管理员角色' : '授予管理员角色'}
          </NativeSelectOption>
        </NativeSelect>
        <FieldDescription>
          封禁只阻止 Workshop 写操作，不撤销角色，也不会自动下架已发布内容。
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="publisher-administration-reason">原因</FieldLabel>
        <Textarea
          disabled={pending}
          id="publisher-administration-reason"
          maxLength={2000}
          name="reason"
          placeholder="说明这次调整的原因"
          required
          rows={4}
        />
        <FieldDescription>原因会保存在安全操作记录中，不会显示在公开发布者页面。</FieldDescription>
      </Field>
      <div className="c-admin-form__footer">
        <Button disabled={pending} type="submit" variant="destructive">
          {pending ? '正在提交…' : '确认修改'}
        </Button>
        {message ? (
          <p
            aria-live="polite"
            className={message.kind === 'error'
              ? 'c-admin-form__message c-admin-form__message--error'
              : 'c-admin-form__message c-admin-form__message--success'}
          >
            {message.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
