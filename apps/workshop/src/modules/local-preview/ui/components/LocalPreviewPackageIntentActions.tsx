'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { Button } from '@daoyuan/ui/button';
import { ArrowUpCircle, Pin, Trash2, Undo2, Unlink, X } from 'lucide-react';

import type {
  LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/ui/view-model';

import { localPreviewNodeLabelText } from './node-label-text';

export type LocalPreviewPackageIntent =
  | Readonly<{ operation: 'add-unlocked' }>
  | Readonly<{ operation: 'pin'; version: string }>
  | Readonly<{ operation: 'remove' | 'clear' }>;

type RunPackageMutation = (
  operationId: string,
  operation: () => Promise<boolean>,
  successMessage: string,
) => Promise<void>;

export function LocalPreviewPackageIntentActions({
  availableUpdateVersion = null,
  disabled,
  node,
  runMutation,
  setPackageIntent,
}: Readonly<{
  availableUpdateVersion?: string | null;
  disabled: boolean;
  node: LocalPreviewInteractionNodeV1;
  runMutation: RunPackageMutation;
  setPackageIntent(
    packageId: string,
    intent: LocalPreviewPackageIntent,
  ): Promise<boolean>;
}>) {
  const t = useTranslations(localPreviewExplorerMessages);
  if (node.kind !== 'package') return null;

  const title = localPreviewNodeLabelText(node.label, t);
  const nextVersion = node.versions.next;
  const canChangePin = node.membership.next
    && nextVersion !== null
    && (node.hardPinned || node.canPinVersion);

  return (
    <>
      {availableUpdateVersion !== null ? (
        <Button
          disabled={disabled || !node.canChangeMembership}
          onClick={() => {
            void runMutation(
              `update-node:${node.nodeId}`,
              () => setPackageIntent(node.ownerId, {
                operation: 'pin', version: availableUpdateVersion,
              }),
              t("update_to_vvalue_prepared", { value1: availableUpdateVersion }),
            );
          }}
          size="sm"
          type="button"
        >
          <ArrowUpCircle aria-hidden="true" data-icon="inline-start" />
          {t("update_to_v")}{availableUpdateVersion}
        </Button>
      ) : null}
      {canChangePin ? (
        <Button
          aria-label={node.hardPinned
            ? t("unpin_vvalue", { value1: nextVersion })
            : t("pin_vvalue", { value1: nextVersion })}
          disabled={disabled}
          onClick={() => {
            void runMutation(
              `pin-node:${node.nodeId}`,
              () => setPackageIntent(
                node.ownerId,
                node.hardPinned
                  ? { operation: 'add-unlocked' }
                  : { operation: 'pin', version: nextVersion },
              ),
              node.hardPinned
                ? t("unlocked")
                : t("vvalue_pinned", { value1: nextVersion }),
            );
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          {node.hardPinned ? (
            <Unlink aria-hidden="true" data-icon="inline-start" />
          ) : (
            <Pin aria-hidden="true" data-icon="inline-start" />
          )}
          {node.hardPinned ? t("unlock") : `v${nextVersion}`}
        </Button>
      ) : null}
      {node.canChangeMembership ? (
        node.hardExcluded ? (
          <Button
            disabled={disabled}
            onClick={() => {
              void runMutation(
                `membership-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'clear' }),
                t("current_installation_retained"),
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <Undo2 aria-hidden="true" data-icon="inline-start" />
            {t("keep")}</Button>
        ) : node.membership.installed ? (
          <Button
            aria-label={t("remove_value", { value1: title })}
            disabled={disabled}
            onClick={() => {
              void runMutation(
                `membership-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'remove' }),
                t("removal_of_this_extension_prepared"),
              );
            }}
            size="icon-sm"
            title={t("remove_value", { value1: title })}
            type="button"
            variant="destructive"
          >
            <Trash2 aria-hidden="true" data-icon="inline-start" />
          </Button>
        ) : (
          <Button
            aria-label={t("cancel_pending_installation")}
            disabled={disabled}
            onClick={() => {
              void runMutation(
                `membership-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'clear' }),
                t("installation_cancelled"),
              );
            }}
            size="icon-sm"
            title={t("cancel_pending_installation")}
            type="button"
            variant="ghost"
          >
            <X aria-hidden="true" data-icon="inline-start" />
          </Button>
        )
      ) : null}
    </>
  );
}
