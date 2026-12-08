'use client';
import { translate, selectMessage, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../publisher-messages';
import { messages as sharedMessages } from '../shared-messages';

import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import {
  ChevronDown,
  History,
  ShieldMinus,
  ShieldPlus,
  TriangleAlert,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { ReactNode } from 'react';

import {
  workshopPublisherAdminMutationResponseSchemaV1,
  type WorkshopPublisherDetailReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';

import { AdministrationRowMenuAction, AdministrationRowMenuSeparator } from '../administration-list';
import { useManagementNavigationAccess } from '../administration-navigation';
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
  const sharedCopy = useTranslations(sharedMessages);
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
        report: { subsystem: 'administration', operation: 'change_publisher_security' },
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
        pendingLabel={sharedCopy("packagemoderationaction.submitting")}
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
 * Whether the viewer may change accounts. Every account action needs the `manage_roles`
 * capability, which is what opens Publishers in the viewer's navigation read; while that read is
 * unknown the actions stay offered, and the server checks each one either way.
 */
export function useCanManagePublisherAccounts(): boolean {
  const navigation = useManagementNavigationAccess();
  return navigation === undefined || navigation.destinations.includes('publishers');
}

/**
 * The account's Manage account menu. Each item names one action, the one that applies now (Revoke
 * for a held role, Unban for a banned account), and opens that action's reason dialog. Every action
 * rechecks the viewer's permissions and the account's current state on the server.
 */
export function PublisherAccountMenu({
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
  // Only banning takes the danger tone in the menu; a role's revocation reads as an ordinary item.
  const item = ({ trigger }: typeof status, tone?: 'danger') => (
    <AdministrationRowMenuAction
      disabled={trigger.disabled}
      icon={trigger.icon}
      onSelect={trigger.open}
      tone={tone}
    >
      {translateCopy('publisheraccountmenu.item', { action: trigger.label })}
    </AdministrationRowMenuAction>
  );

  return (
    <>
      <DropdownMenu key={disabled ? 'paused' : 'active'}>
        <DropdownMenuTrigger asChild>
          <Button
            // The board pads the trigger 12px on both sides; the chevron would otherwise trim the end to 10px.
            className="has-data-[icon=inline-end]:pr-3"
            disabled={disabled}
            type="button"
            variant="outline"
          >
            {translateCopy('publisheraccountmenu.manageAccount')}
            <ChevronDown aria-hidden="true" data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="c-admin-menu c-admin-menu--account" collisionPadding={12}>
          {item(moderator)}
          {item(admin)}
          <AdministrationRowMenuSeparator />
          {item(status, status.trigger.danger ? 'danger' : undefined)}
        </DropdownMenuContent>
      </DropdownMenu>
      {status.dialog}
      {moderator.dialog}
      {admin.dialog}
      {status.notice}
      {moderator.notice}
      {admin.notice}
    </>
  );
}
