'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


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
  >, locale: Locale = DEFAULT_LOCALE,
) {
  const targetLabel =
    `${publisher.displayName}（@${publisher.username}，${publisher.publisherId}）`;
  const selfActionWarning = publisher.viewerIsTarget
    ? operation === 'status:ban'
      ? translate(messages, locale, "operationpolicy.thisIsYourSignedInAccountConfirmingImmediatelyRemoves")
      : operation === 'role:revoke:admin'
        ? translate(messages, locale, "operationpolicy.thisIsYourSignedInAccountConfirmingMayImmediately")
        : operation === 'role:revoke:moderator'
          ? translate(messages, locale, "operationpolicy.thisIsYourSignedInAccountConfirmingImmediatelyRemoves2")
          : undefined
    : undefined;
  switch (operation) {
    case 'status:ban':
      return {
        title: translate(messages, locale, "operationpolicy.banPublisher"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmBan"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountWillNoLongerBeAbleToPerform"),
        irreversibility: translate(messages, locale, "operationpolicy.thisSecurityActionIsRecordedPermanentlyRestoringTheAccount"),
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
    case 'status:unban':
      return {
        title: translate(messages, locale, "operationpolicy.unbanPublisher"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmUnban"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountRegainsWorkshopWritePermissionsAllowedByIts"),
        irreversibility: translate(messages, locale, "operationpolicy.thisSecurityActionIsRecordedPermanentlyTheOriginalBan"),
      };
    case 'role:grant:moderator':
      return {
        title: translate(messages, locale, "operationpolicy.grantReviewerRole"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmReviewerGrant"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountGainsReviewAndPublicationRetryPermissionsFor"),
        irreversibility: translate(messages, locale, "operationpolicy.thisPermissionActionIsRecordedPermanentlyRevocationRequiresA"),
      };
    case 'role:revoke:moderator':
      return {
        title: translate(messages, locale, "operationpolicy.revokeReviewerRole"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmReviewerRevocation"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountLosesReviewAndPublicationRetryPermissionsFor"),
        irreversibility: translate(messages, locale, "operationpolicy.thisPermissionActionIsRecordedPermanentlyRegrantingRequiresA"),
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
    case 'role:grant:admin':
      return {
        title: translate(messages, locale, "operationpolicy.grantAdministratorRole"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmAdministratorGrant"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountGainsWorkshopAdministrationAndPermissionManagementCapabilities"),
        irreversibility: translate(messages, locale, "operationpolicy.thisPermissionActionIsRecordedPermanentlyRevocationRequiresA"),
      };
    case 'role:revoke:admin':
      return {
        title: translate(messages, locale, "operationpolicy.revokeAdministratorRole"),
        confirmLabel: translate(messages, locale, "operationpolicy.confirmAdministratorRevocation"),
        targetLabel,
        consequence: translate(messages, locale, "operationpolicy.thisAccountLosesWorkshopAdministrationAndPermissionManagementCapabilities"),
        irreversibility: translate(messages, locale, "operationpolicy.thisPermissionActionIsRecordedPermanentlyAnotherAdministratorMust"),
        ...(selfActionWarning ? { selfActionWarning } : {}),
      };
  }
}

function PublisherSecurityActionsForm({
  disabled = false,
  onReadModelChanged,
  publisher,
}: PublisherSecurityActionsProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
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
      setMessage({ kind: 'error', text: translateCopy("publishersecurityactionsform.selectAValidActionAndEnterAReason") });
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error ? error.message : translateCopy("publishersecurityactionsform.checkTheActionReason"),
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
        operationLabel: translateCopy("publishersecurityactionsform.publisherStateOrPermissionChange"),
        responseSchema: workshopPublisherAdminMutationResponseSchemaV1,
      });
      reusableIdentity.current = null;
      setPrepared(null);
      formRef.current?.reset();
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setMessage(refreshed
        ? { kind: 'success', text: translateCopy("publishersecurityactionsform.actionRecordedCurrentStateRefreshed") }
        : {
            kind: 'error',
            text: translateCopy("publishersecurityactionsform.actionRecordedButTheLatestAccountStateCouldNot"),
          });
    } catch (error) {
      setPrepared(null);
      const conflict = administrationConflictPresentation(error, locale);
      setMessage({
        kind: 'error',
        text: conflict !== null
          ? conflict.message
          : presentWorkshopMutationFailure(
              error,
              translateCopy("publishersecurityactionsform.theActionDidNotCompleteCheckTheReasonAnd"),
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
          <FieldLabel htmlFor="publisher-administration-operation">{translateCopy("publishersecurityactionsform.actionToPerform")}</FieldLabel>
          <NativeSelect
            defaultValue={publisher.status === 'active' ? 'status:ban' : 'status:unban'}
            disabled={disabled || pending}
            id="publisher-administration-operation"
            name="operation"
          >
            <NativeSelectOption value={publisher.status === 'active' ? 'status:ban' : 'status:unban'}>
              {publisher.status === 'active' ? translateCopy("publishersecurityactionsform.banPublisher") : translateCopy("publishersecurityactionsform.unbanPublisher")}
            </NativeSelectOption>
            <NativeSelectOption value={hasModerator ? 'role:revoke:moderator' : 'role:grant:moderator'}>
              {hasModerator ? translateCopy("publishersecurityactionsform.revokeReviewerRole") : translateCopy("publishersecurityactionsform.grantReviewerRole")}
            </NativeSelectOption>
            <NativeSelectOption value={hasAdmin ? 'role:revoke:admin' : 'role:grant:admin'}>
              {hasAdmin ? translateCopy("publishersecurityactionsform.revokeAdministratorRole") : translateCopy("publishersecurityactionsform.grantAdministratorRole")}
            </NativeSelectOption>
          </NativeSelect>
          <FieldDescription>
            {translateCopy("publishersecurityactionsform.bansPreventWorkshopWritesTheyDoNotRevokeRoles")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="publisher-administration-reason">{translateCopy("publishersecurityactionsform.reason")}</FieldLabel>
          <Textarea
            disabled={disabled || pending}
            id="publisher-administration-reason"
            maxLength={2000}
            name="reason"
            placeholder={translateCopy("publishersecurityactionsform.explainTheReasonForThisChange")}
            required
            rows={4}
          />
          <FieldDescription>{translateCopy("publishersecurityactionsform.theReasonIsStoredInSecurityActionRecordsAnd")}</FieldDescription>
        </Field>
        <div className="c-admin-form__footer">
          <Button
            disabled={disabled || pending}
            ref={confirmationTriggerRef}
            type="submit"
            variant="destructive"
          >
            {pending ? translateCopy("packagemoderationaction.submitting") : translateCopy("publishersecurityactionsform.continueToConfirmation")}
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
          publisher, locale,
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
