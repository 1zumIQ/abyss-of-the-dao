'use client';
import { translate, selectMessage, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';

import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import {
  History,
  ShieldMinus,
  ShieldPlus,
  TriangleAlert,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import {
  workshopPublisherAdminMutationResponseSchemaV1,
  type WorkshopPublisherDetailReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';

import { roleLabel, statusLabel } from '../format';
import {
  buildPublisherAdministrationMutation,
  type PublisherAdministrationOperation,
} from './commands';
import { AdministrationNotice } from './administration-notice';
import { useModerationReasonAction } from './moderation-reason-action';
import { ModerationReasonDialog, type ModerationReasonEffect } from './moderation-reason-dialog';

type AdministrationMessageKey = keyof (typeof messages)['en'];

/** The account's own reason limit, longer than a work's. */
const PUBLISHER_REASON_MAX_LENGTH = 2000;

type AdministeredPublisher = Pick<
  WorkshopPublisherDetailReadModelV1,
  | 'displayName'
  | 'publisherId'
  | 'roles'
  | 'securityRevision'
  | 'status'
  | 'username'
  | 'viewerIsTarget'
>;

/**
 * The three things an account action can change, each holding the one operation that applies now:
 * ban or unban, and grant or revoke each role.
 */
type PublisherAdministrationSlot = 'status' | 'moderator' | 'admin';

const PUBLISHER_ADMINISTRATION_SLOTS = ['status', 'moderator', 'admin'] as const;

function slotOperation(
  slot: PublisherAdministrationSlot,
  publisher: Pick<AdministeredPublisher, 'roles' | 'status'>,
): PublisherAdministrationOperation {
  switch (slot) {
    case 'status':
      return publisher.status === 'active' ? 'status:ban' : 'status:unban';
    case 'moderator':
      return publisher.roles.includes('moderator') ? 'role:revoke:moderator' : 'role:grant:moderator';
    case 'admin':
      return publisher.roles.includes('admin') ? 'role:revoke:admin' : 'role:grant:admin';
  }
}

/** What an operation is called and does, and how its dialog asks for it. */
function operationPolicy(
  operation: PublisherAdministrationOperation,
  publisher: Pick<AdministeredPublisher, 'displayName' | 'viewerIsTarget'>,
  locale: Locale,
): Readonly<{
  label: string;
  title: string;
  confirmLabel: string;
  icon: ReactNode;
  effects: readonly ModerationReasonEffect[];
  danger: boolean;
}> {
  const t = (key: AdministrationMessageKey, values?: MessageParameters) =>
    translate(messages, locale, key, values);
  const name = { name: publisher.displayName };
  const selfActionWarning = publisher.viewerIsTarget
    ? operation === 'status:ban'
      ? t("operationpolicy.thisIsYourSignedInAccountConfirmingImmediatelyRemoves")
      : operation === 'role:revoke:admin'
        ? t("operationpolicy.thisIsYourSignedInAccountConfirmingMayImmediately")
        : operation === 'role:revoke:moderator'
          ? t("operationpolicy.thisIsYourSignedInAccountConfirmingImmediatelyRemoves2")
          : undefined
    : undefined;
  const effects = (
    icon: ReactNode,
    consequence: string,
    record: string,
  ): ModerationReasonEffect[] => [
    { icon, text: consequence },
    { icon: <History aria-hidden="true" />, text: record },
    ...(selfActionWarning
      ? [{ icon: <TriangleAlert aria-hidden="true" />, text: selfActionWarning, tone: 'danger' as const }]
      : []),
  ];
  switch (operation) {
    case 'status:ban':
      return {
        label: t("publishersecurityactionsform.banPublisher"),
        title: t("operationpolicy.banPublisher", name),
        confirmLabel: t("operationpolicy.confirmBan"),
        icon: <UserX aria-hidden="true" />,
        danger: true,
        effects: effects(
          <UserX aria-hidden="true" />,
          t("operationpolicy.thisAccountWillNoLongerBeAbleToPerform"),
          t("operationpolicy.thisSecurityActionIsRecordedPermanentlyRestoringTheAccount"),
        ),
      };
    case 'status:unban':
      return {
        label: t("publishersecurityactionsform.unbanPublisher"),
        title: t("operationpolicy.unbanPublisher", name),
        confirmLabel: t("operationpolicy.confirmUnban"),
        icon: <UserCheck aria-hidden="true" />,
        danger: false,
        effects: effects(
          <UserCheck aria-hidden="true" />,
          t("operationpolicy.thisAccountRegainsWorkshopWritePermissionsAllowedByIts"),
          t("operationpolicy.thisSecurityActionIsRecordedPermanentlyTheOriginalBan"),
        ),
      };
    case 'role:grant:moderator':
      return {
        label: t("publishersecurityactionsform.grantReviewerRole"),
        title: t("operationpolicy.grantReviewerRole", name),
        confirmLabel: t("operationpolicy.confirmReviewerGrant"),
        icon: <ShieldPlus aria-hidden="true" />,
        danger: false,
        effects: effects(
          <ShieldPlus aria-hidden="true" />,
          t("operationpolicy.thisAccountGainsReviewAndPublicationRetryPermissionsFor"),
          t("operationpolicy.thisPermissionActionIsRecordedPermanentlyRevocationRequiresA"),
        ),
      };
    case 'role:revoke:moderator':
      return {
        label: t("publishersecurityactionsform.revokeReviewerRole"),
        title: t("operationpolicy.revokeReviewerRole", name),
        confirmLabel: t("operationpolicy.confirmReviewerRevocation"),
        icon: <ShieldMinus aria-hidden="true" />,
        danger: true,
        effects: effects(
          <ShieldMinus aria-hidden="true" />,
          t("operationpolicy.thisAccountLosesReviewAndPublicationRetryPermissionsFor"),
          t("operationpolicy.thisPermissionActionIsRecordedPermanentlyRegrantingRequiresA"),
        ),
      };
    case 'role:grant:admin':
      return {
        label: t("publishersecurityactionsform.grantAdministratorRole"),
        title: t("operationpolicy.grantAdministratorRole", name),
        confirmLabel: t("operationpolicy.confirmAdministratorGrant"),
        icon: <ShieldPlus aria-hidden="true" />,
        danger: false,
        effects: effects(
          <ShieldPlus aria-hidden="true" />,
          t("operationpolicy.thisAccountGainsWorkshopAdministrationAndPermissionManagementCapabilities"),
          t("operationpolicy.thisPermissionActionIsRecordedPermanentlyRevocationRequiresA"),
        ),
      };
    case 'role:revoke:admin':
      return {
        label: t("publishersecurityactionsform.revokeAdministratorRole"),
        title: t("operationpolicy.revokeAdministratorRole", name),
        confirmLabel: t("operationpolicy.confirmAdministratorRevocation"),
        icon: <ShieldMinus aria-hidden="true" />,
        danger: true,
        effects: effects(
          <ShieldMinus aria-hidden="true" />,
          t("operationpolicy.thisAccountLosesWorkshopAdministrationAndPermissionManagementCapabilities"),
          t("operationpolicy.thisPermissionActionIsRecordedPermanentlyAnotherAdministratorMust"),
        ),
      };
  }
}

/** What a trigger needs to offer one account action. */
type PublisherAdministrationTrigger = Readonly<{
  danger: boolean;
  disabled: boolean;
  icon: ReactNode;
  label: string;
  open: () => void;
}>;

/**
 * One account action slot: the operation that applies to the account now, its reason dialog and
 * its outcome notice. The slot outlives the operation, so the notice of a ban stays once the
 * account reloads as banned and the slot offers an unban.
 */
function usePublisherAdministrationAction({
  disabled,
  onReadModelChanged,
  publisher,
  slot,
}: Readonly<{
  disabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  publisher: AdministeredPublisher;
  slot: PublisherAdministrationSlot;
}>): Readonly<{ dialog: ReactNode; notice: ReactNode; trigger: PublisherAdministrationTrigger }> {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const operation = slotOperation(slot, publisher);
  const policy = operationPolicy(operation, publisher, locale);
  const {
    changeOpen,
    error,
    errorDetails,
    notice,
    open,
    pending,
    reasonInvalid,
    submit,
  } = useModerationReasonAction({
    copy: {
      committed: selectMessage(messages, "publishersecurityactionsform.actionRecordedCurrentStateRefreshed"),
      failed: selectMessage(messages, "publishersecurityactionsform.theActionDidNotCompleteCheckTheReasonAnd"),
      reloadFailed: selectMessage(messages, "publishersecurityactionsform.actionRecordedButTheLatestAccountStateCouldNot"),
    },
    disabled,
    failureOperation: 'administration_publisher',
    onReadModelChanged,
    request: (reason) => ({
      intent: {
        operation,
        publisherId: publisher.publisherId,
        reason,
        revision: publisher.securityRevision,
        roles: publisher.roles,
        status: publisher.status,
      },
      send: (mutationId) => sendWorkshopMutation({
        ...buildPublisherAdministrationMutation({ mutationId, operation, publisher, reason }),
        operationLabel: translateCopy("publishersecurityactionsform.publisherStateOrPermissionChange"),
        responseSchema: workshopPublisherAdminMutationResponseSchemaV1,
      }),
    }),
  });

  const context = [
    `@${publisher.username}`,
    statusLabel(publisher.status, locale),
    ...publisher.roles.map((role) => roleLabel(role, locale)),
  ].join(' · ');

  return {
    dialog: (
      <ModerationReasonDialog
        confirmLabel={policy.confirmLabel}
        confirmVariant={policy.danger ? 'destructive' : 'default'}
        description={translateCopy("operationpolicy.lead")}
        effects={policy.effects}
        error={error}
        errorDetails={errorDetails}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={open}
        pending={pending}
        pendingLabel={translateCopy("packagemoderationaction.submitting")}
        reasonDescription={translateCopy("publishersecurityactionsform.theReasonIsStoredInSecurityActionRecordsAnd")}
        reasonId={`publisher-reason-${slot}`}
        reasonInvalid={reasonInvalid}
        reasonLabel={translateCopy("publishersecurityactionsform.reason")}
        reasonMaxLength={PUBLISHER_REASON_MAX_LENGTH}
        target={{
          title: publisher.displayName,
          context,
          cover: { shape: 'round', toneKey: publisher.publisherId },
          id: {
            copyLabel: translateCopy("moderationtarget.copyPublisherId"),
            label: translateCopy("moderationtarget.publisherId"),
            operation: 'copy-administration-publisher-id',
            value: publisher.publisherId,
          },
        }}
        title={policy.title}
      />
    ),
    notice: <AdministrationNotice notice={notice} />,
    trigger: {
      danger: policy.danger,
      disabled: disabled || pending,
      icon: policy.icon,
      label: policy.label,
      open: () => changeOpen(true),
    },
  };
}

/**
 * The account's actions: pick one, then confirm it with a reason in its own dialog. Each action
 * rechecks the viewer's permissions and the account's current state on the server.
 */
export function PublisherSecurityActions({
  disabled = false,
  onReadModelChanged,
  publisher,
}: Readonly<{
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  publisher: AdministeredPublisher;
}>) {
  const translateCopy = useTranslations(messages);
  const status = usePublisherAdministrationAction({ disabled, onReadModelChanged, publisher, slot: 'status' });
  const moderator = usePublisherAdministrationAction({ disabled, onReadModelChanged, publisher, slot: 'moderator' });
  const admin = usePublisherAdministrationAction({ disabled, onReadModelChanged, publisher, slot: 'admin' });
  const actions = { status, moderator, admin } as const;
  const [selected, setSelected] = useState<PublisherAdministrationSlot>('status');
  const chosen = actions[selected].trigger;

  return (
    <div className="c-admin-form">
      <Field>
        <FieldLabel htmlFor="publisher-administration-operation">{translateCopy("publishersecurityactionsform.actionToPerform")}</FieldLabel>
        <NativeSelect
          disabled={disabled}
          id="publisher-administration-operation"
          onChange={(event) => {
            const slot = PUBLISHER_ADMINISTRATION_SLOTS.find((value) => value === event.currentTarget.value);
            if (slot) setSelected(slot);
          }}
          value={selected}
        >
          {PUBLISHER_ADMINISTRATION_SLOTS.map((slot) => (
            <NativeSelectOption key={slot} value={slot}>{actions[slot].trigger.label}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <div className="c-admin-form__footer">
        <Button
          disabled={chosen.disabled}
          onClick={chosen.open}
          type="button"
          variant={chosen.danger ? 'destructive' : 'default'}
        >
          {translateCopy("publishersecurityactionsform.continueToConfirmation")}
        </Button>
        {status.notice}
        {moderator.notice}
        {admin.notice}
      </div>
      {status.dialog}
      {moderator.dialog}
      {admin.dialog}
    </div>
  );
}
