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
  HighRiskConfirmDialog,
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
} from '@/modules/shell/ui';

import {
  buildPublisherAdministrationMutation,
  canonicalizeAdministrationReason,
  publisherAdministrationOperationSchema,
} from './commands';
import { administrationConflictPresentation } from './administration-conflict-presentation';

type ReusableMutationIdentity = Readonly<{
  fingerprint: string;
  mutationId: string;
}>;

type PublisherAdministrationOperation =
  | 'status:ban'
  | 'status:unban'
  | 'role:grant:moderator'
  | 'role:revoke:moderator'
  | 'role:grant:admin'
  | 'role:revoke:admin';

type PreparedPublisherAdministration = Readonly<{
  operation: PublisherAdministrationOperation;
  reason: string;
}>;

type PublisherSecurityActionsProps = Readonly<{
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  publisher: Pick<
    WorkshopPublisherDetailReadModelV1,
    | 'displayName'
    | 'publisherId'
    | 'roles'
    | 'securityRevision'
    | 'status'
    | 'username'
    | 'viewerIsTarget'
  >;
}>;

function operationPolicy(
  operation: PublisherAdministrationOperation,
  publisher: Pick<
    WorkshopPublisherDetailReadModelV1,
    'displayName' | 'publisherId' | 'username' | 'viewerIsTarget'
  >,
) {
  const targetLabel =
    `${publisher.displayName}（@${publisher.username}，${publisher.publisherId}）`;
  const selfActionWarning = publisher.viewerIsTarget
    ? operation === 'status:ban'
      ? '这是你当前登录的账号；确认后当前账号会立即失去 Workshop 写入资格，且可能无法自行恢复'
      : operation === 'role:revoke:admin'
        ? '这是你当前登录的账号；确认后当前账号可能立即失去管理区访问权，不能自行恢复管理员角色'
        : operation === 'role:revoke:moderator'
          ? '这是你当前登录的账号；确认后当前账号会立即失去审核权限'
          : undefined
    : undefined;
  switch (operation) {
    case 'status:ban':
      return {
        title: '封禁发布者？',
        confirmLabel: '确认封禁',
        targetLabel,
        consequence: '该账号将不能继续执行 Workshop 写操作；既有角色和已发布内容不会自动撤销',
        irreversibility: '本次安全操作记录会永久保留；恢复账号需要另一次独立管理操作',
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
    case 'status:unban':
      return {
        title: '解除发布者封禁？',
        confirmLabel: '确认解除封禁',
        targetLabel,
        consequence: '该账号将重新获得其现有角色允许的 Workshop 写权限',
        irreversibility: '本次安全操作记录会永久保留；原封禁记录不会删除',
      };
    case 'role:grant:moderator':
      return {
        title: '授予审核员角色？',
        confirmLabel: '确认授予审核员',
        targetLabel,
        consequence: '该账号将获得对应内容类型的审核与发布重试权限',
        irreversibility: '本次权限操作记录会永久保留；撤销需要另一次独立管理操作',
      };
    case 'role:revoke:moderator':
      return {
        title: '撤销审核员角色？',
        confirmLabel: '确认撤销审核员',
        targetLabel,
        consequence: '该账号将失去对应内容类型的审核与发布重试权限',
        irreversibility: '本次权限操作记录会永久保留；重新授予需要另一次独立管理操作',
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
    case 'role:grant:admin':
      return {
        title: '授予管理员角色？',
        confirmLabel: '确认授予管理员',
        targetLabel,
        consequence: '该账号将获得 Workshop 管理与权限调整能力',
        irreversibility: '本次权限操作记录会永久保留；撤销需要另一次独立管理操作',
      };
    case 'role:revoke:admin':
      return {
        title: '撤销管理员角色？',
        confirmLabel: '确认撤销管理员',
        targetLabel,
        consequence: '该账号将失去 Workshop 管理与权限调整能力',
        irreversibility: '本次权限操作记录会永久保留；重新授予需要另一名管理员执行独立操作',
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
  }
}

function PublisherSecurityActionsForm({
  disabled = false,
  onReadModelChanged,
  publisher,
}: PublisherSecurityActionsProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const confirmationTriggerRef = useRef<HTMLButtonElement>(null);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [prepared, setPrepared] =
    useState<PreparedPublisherAdministration | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<Readonly<{
    kind: 'error' | 'success';
    text: string;
  }> | null>(null);

  function prepare(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const formData = new FormData(event.currentTarget);
    const operation = publisherAdministrationOperationSchema.safeParse(
      formData.get('operation'),
    );
    const rawReason = formData.get('reason');
    if (!operation.success || typeof rawReason !== 'string') {
      setMessage({ kind: 'error', text: '请选择有效操作并填写原因。' });
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error ? error.message : '请检查操作原因。',
      });
      return;
    }
    setMessage(null);
    setPrepared({ operation: operation.data, reason });
  }

  async function submit(preparedAction: PreparedPublisherAdministration) {
    if (disabled) return;
    const { operation, reason } = preparedAction;
    const fingerprint = JSON.stringify({
      operation,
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
        operation,
        publisher,
        reason,
      });
      await sendWorkshopMutation({
        ...mutation,
        operationLabel: '发布者状态或权限调整',
        responseSchema: workshopPublisherAdminMutationResponseSchemaV1,
      });
      reusableIdentity.current = null;
      setPrepared(null);
      formRef.current?.reset();
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setMessage(refreshed
        ? { kind: 'success', text: '操作已记录，当前状态已刷新。' }
        : {
            kind: 'error',
            text: '操作已记录，但最新账号状态读取失败。请重新读取后确认。',
          });
    } catch (error) {
      setPrepared(null);
      const conflict = administrationConflictPresentation(error);
      setMessage({
        kind: 'error',
        text: conflict !== null
          ? conflict.message
          : presentWorkshopMutationFailure(
              error,
              '操作未完成，请检查原因后重试。',
            ),
      });
      if (conflict !== null) {
        await refreshWorkshopProjection(onReadModelChanged);
      }
    } finally {
      setPending(false);
    }
  }

  const hasModerator = publisher.roles.includes('moderator');
  const hasAdmin = publisher.roles.includes('admin');

  return (
    <>
      <form
        aria-busy={pending || undefined}
        className="c-admin-form"
        onSubmit={prepare}
        ref={formRef}
      >
        <Field>
          <FieldLabel htmlFor="publisher-administration-operation">要执行的操作</FieldLabel>
          <NativeSelect
            defaultValue={publisher.status === 'active' ? 'status:ban' : 'status:unban'}
            disabled={disabled || pending}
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
            disabled={disabled || pending}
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
          <Button
            disabled={disabled || pending}
            ref={confirmationTriggerRef}
            type="submit"
            variant="destructive"
          >
            {pending ? '正在提交…' : '继续确认'}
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
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          confirmationTriggerRef.current?.focus();
        }}
        onConfirm={() => {
          if (prepared) void submit(prepared);
        }}
        onOpenChange={(open) => {
          if (!open && !pending) setPrepared(null);
        }}
        open={!disabled && prepared !== null}
        policy={operationPolicy(
          prepared?.operation ?? 'status:ban',
          publisher,
        )}
      />
    </>
  );
}

export function PublisherSecurityActions(props: PublisherSecurityActionsProps) {
  const { disabled = false, publisher } = props;
  return (
    <PublisherSecurityActionsForm
      {...props}
      key={`${publisher.publisherId}:${publisher.securityRevision}:${
        disabled ? 'disabled' : 'active'
      }`}
    />
  );
}
