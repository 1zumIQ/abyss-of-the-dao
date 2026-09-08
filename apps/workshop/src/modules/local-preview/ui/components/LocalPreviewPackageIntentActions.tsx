'use client';

import { Button } from '@daoyuan/ui/button';
import { ArrowUpCircle, Pin, Trash2, Undo2, Unlink, X } from 'lucide-react';

import type {
  LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/ui/view-model';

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
  if (node.kind !== 'package') return null;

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
              `已准备更新至 v${availableUpdateVersion}。`,
            );
          }}
          size="sm"
          type="button"
        >
          <ArrowUpCircle aria-hidden="true" data-icon="inline-start" />
          更新至 v{availableUpdateVersion}
        </Button>
      ) : null}
      {canChangePin ? (
        <Button
          aria-label={node.hardPinned
            ? `解除固定 v${nextVersion}`
            : `固定 v${nextVersion}`}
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
                ? '已解锁。'
                : `已固定 v${nextVersion}。`,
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
          {node.hardPinned ? '解锁' : `v${nextVersion}`}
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
                '已保留当前安装。',
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <Undo2 aria-hidden="true" data-icon="inline-start" />
            保留
          </Button>
        ) : node.membership.installed ? (
          <Button
            aria-label={`移除 ${node.title}`}
            disabled={disabled}
            onClick={() => {
              void runMutation(
                `membership-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'remove' }),
                '已准备移除该扩展。',
              );
            }}
            size="icon-xs"
            title={`移除 ${node.title}`}
            type="button"
            variant="destructive"
          >
            <Trash2 aria-hidden="true" data-icon="inline-start" />
          </Button>
        ) : (
          <Button
            aria-label="取消准备安装"
            disabled={disabled}
            onClick={() => {
              void runMutation(
                `membership-node:${node.nodeId}`,
                () => setPackageIntent(node.ownerId, { operation: 'clear' }),
                '已取消安装。',
              );
            }}
            size="icon-xs"
            title="取消准备安装"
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
