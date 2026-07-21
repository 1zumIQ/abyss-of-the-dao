'use client';

import { useState, type ReactNode } from 'react';

import {
  useWorkshopPreview,
  type WorkshopPreviewPackageIntent,
} from '@/modules/local-preview/ui/session';
import type { WorkshopPreviewWorkerViewStateV4 } from '@/modules/local-preview/worker';
import type { ConsumerDirectoryItemV1 } from '@/modules/registry/domain';

type PackageIntent = WorkshopPreviewWorkerViewStateV4['packageIntents'][number];
type PackageNode = WorkshopPreviewWorkerViewStateV4['projection']['graph']['nodes'][number];

export type ConsumerPackageSelection = Readonly<{
  actualVersion: string | null;
  proposedVersion: string | null;
  actual: boolean;
  proposed: boolean;
  hardPinned: boolean;
  intent: PackageIntent | null;
}>;

export function selectConsumerPackageSelection(
  state: WorkshopPreviewWorkerViewStateV4,
  packageId: string,
): ConsumerPackageSelection {
  const node: PackageNode | undefined = state.projection.graph.nodes.find((candidate) => (
    candidate.kind === 'package' && candidate.ownerId === packageId
  ));
  const intent = state.packageIntents.find((candidate) => (
    candidate.packageId === packageId
  )) ?? null;
  return Object.freeze({
    actualVersion: node?.versions.actual ?? null,
    proposedVersion: node?.versions.proposed ?? null,
    actual: node?.membership.actual ?? false,
    proposed: node?.membership.proposed ?? false,
    hardPinned: node?.hardPinned ?? false,
    intent,
  });
}

export function describeConsumerPackageSelection(
  selection: ConsumerPackageSelection,
): string {
  const actual = selection.actual
    ? `当前 v${selection.actualVersion ?? '未知'}`
    : '当前未安装';
  const proposed = selection.proposed
    ? selection.proposedVersion === null
      ? '调整后版本待检查'
      : `调整后 v${selection.proposedVersion}`
    : '调整后不安装';
  return `${actual} · ${proposed}`;
}

function usePackageIntentCommand(packageId: string) {
  const { actions } = useWorkshopPreview();
  const [pending, setPending] = useState(false);
  const execute = async (intent: WorkshopPreviewPackageIntent) => {
    if (pending) return;
    setPending(true);
    try {
      await actions.setPackageIntent(packageId, intent);
    } finally {
      setPending(false);
    }
  };
  return { execute, pending } as const;
}

function CatalogActionNote({
  unsupportedCard,
  interactive,
  status,
}: Readonly<{
  unsupportedCard: boolean;
  interactive: boolean;
  status: 'loading' | 'ready' | 'failed' | 'not-found';
}>) {
  if (status === 'failed') return <span>本地目录不可用，当前为只读内容</span>;
  if (status !== 'ready') return <span>正在核验本地目录，当前为只读内容</span>;
  if (!interactive) return <span>本地快照已过期，刷新后可继续调整</span>;
  if (unsupportedCard) return <span>当前角色卡版本不支持新增、切换或锁定内容</span>;
  return <span>调整会在当前设备完成依赖检查</span>;
}

export function DirectoryPackageIntentAction({
  item,
  interactive,
  status,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
  interactive: boolean;
  status: 'loading' | 'ready' | 'failed' | 'not-found';
}>) {
  const { state } = useWorkshopPreview();
  const selection = selectConsumerPackageSelection(state, item.packageId);
  const { execute, pending } = usePackageIntentCommand(item.packageId);
  const [selectedVersion, setSelectedVersion] = useState('');
  const addUnlocked = selection.intent?.operation === 'add-unlocked';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || state.card?.status === 'unsupported-card';
  const removed = selection.actual && !selection.proposed;
  let mainIntent: WorkshopPreviewPackageIntent | null = null;
  let mainLabel: string;
  if (removed) {
    mainIntent = { operation: 'clear' };
    mainLabel = '撤销移除';
  } else if (selection.hardPinned) {
    mainIntent = selection.actual
      ? { operation: 'clear' }
      : { operation: 'add-unlocked' };
    mainLabel = '取消锁定 · 优先最新版';
  } else if (addUnlocked) {
    mainLabel = '已加入 · 优先最新版';
  } else if (selection.actual) {
    mainLabel = `已安装 v${selection.actualVersion ?? '未知'}`;
  } else if (selection.proposed) {
    mainLabel = selection.proposedVersion === null
      ? '已在方案中 · 版本待检查'
      : `已在方案中 v${selection.proposedVersion}`;
  } else {
    mainIntent = { operation: 'add-unlocked' };
    mainLabel = '+ 优先最新版';
  }

  return (
    <div className="c-pub-card-action">
      <div className="c-pub-split-action" role="group" aria-label={`${item.latestRelease.displayName} 本地方案`}>
        <button
          className="c-button c-pub-split-action__main"
          type="button"
          disabled={
            disabled
            || mainIntent === null
            || (
              mainIntent.operation === 'add-unlocked'
              && candidateDisabled
            )
          }
          onClick={() => {
            if (mainIntent !== null) void execute(mainIntent);
          }}
        >
          {mainLabel}
        </button>
        <label className="sr-only" htmlFor={`package-version-${item.packageId}`}>
          锁定 {item.latestRelease.displayName} 的版本
        </label>
        <select
          className="c-select c-pub-split-action__select"
          id={`package-version-${item.packageId}`}
          value={selectedVersion}
          disabled={candidateDisabled}
          onChange={(event) => {
            const version = event.currentTarget.value;
            setSelectedVersion('');
            if (version) void execute({ operation: 'pin', version });
          }}
        >
          <option value="">锁定版本…</option>
          {item.recentAvailableVersions.map((version) => (
            <option key={version} value={version}>v{version}</option>
          ))}
        </select>
      </div>
      <p className="c-pub-action-status" aria-live="polite">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          interactive={interactive}
          status={status}
          unsupportedCard={state.card?.status === 'unsupported-card'}
        />
      </p>
    </div>
  );
}

export function ExactReleaseIntentActions({
  packageId,
  version,
  availability,
  interactive,
  status,
}: Readonly<{
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  interactive: boolean;
  status: 'loading' | 'ready' | 'failed' | 'not-found';
}>) {
  const { state } = useWorkshopPreview();
  const selection = selectConsumerPackageSelection(state, packageId);
  const { execute, pending } = usePackageIntentCommand(packageId);
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || state.card?.status === 'unsupported-card';
  const selected = selection.proposed && selection.proposedVersion === version;
  const installed = selection.actual && selection.actualVersion === version;
  const removing = selection.intent?.operation === 'remove';

  let primary: ReactNode = null;
  if (availability === 'available') {
    if (selection.hardPinned && selected) {
      primary = (
        <button
          className="c-button c-button--lg"
          type="button"
          disabled={selection.actual ? disabled : candidateDisabled}
          onClick={() => void execute(
            selection.actual
              ? { operation: 'clear' }
              : { operation: 'add-unlocked' },
          )}
        >
          取消锁定 · 优先最新版
        </button>
      );
    } else if (selected) {
      primary = (
        <button className="c-button c-button--lg" type="button" disabled>
          {installed ? `已安装 v${version}` : `已选择 v${version}`}
        </button>
      );
    } else {
      primary = (
        <button
          className="c-button c-button--lg"
          type="button"
          disabled={candidateDisabled}
          onClick={() => void execute({ operation: 'pin', version })}
        >
          {selection.actual || selection.proposed
            ? `切换到 v${version}`
            : `+ 加入 v${version}`}
        </button>
      );
    }
  }

  return (
    <div className="c-pub-release-actions">
      <div className="c-pub-release-actions__buttons">
        {primary}
        {availability === 'available' && selected && !selection.hardPinned ? (
          <button
            className="c-button c-button--outline"
            type="button"
            disabled={candidateDisabled}
            onClick={() => void execute({ operation: 'pin', version })}
          >
            锁定此版本
          </button>
        ) : null}
        {selection.actual ? (
          <button
            className="c-button c-button--ghost"
            type="button"
            disabled={disabled}
            onClick={() => void execute({ operation: removing ? 'clear' : 'remove' })}
          >
            {removing ? '撤销移除' : '移出配置'}
          </button>
        ) : selection.proposed ? (
          <button
            className="c-button c-button--ghost"
            type="button"
            disabled={disabled}
            onClick={() => void execute({ operation: 'clear' })}
          >
            取消加入
          </button>
        ) : null}
      </div>
      <p className="c-pub-action-status" aria-live="polite">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          interactive={interactive}
          status={status}
          unsupportedCard={state.card?.status === 'unsupported-card'}
        />
      </p>
    </div>
  );
}

export function UnavailablePackageIntentActions({
  packageId,
  interactive,
  status,
}: Readonly<{
  packageId: string;
  interactive: boolean;
  status: 'loading' | 'ready' | 'failed' | 'not-found';
}>) {
  const { state } = useWorkshopPreview();
  const selection = selectConsumerPackageSelection(state, packageId);
  const { execute, pending } = usePackageIntentCommand(packageId);
  const removing = selection.intent?.operation === 'remove';
  return (
    <div className="c-pub-release-actions">
      {selection.actual ? (
        <button
          className="c-button c-button--ghost"
          type="button"
          disabled={!interactive || pending}
          onClick={() => void execute({ operation: removing ? 'clear' : 'remove' })}
        >
          {removing ? '撤销移除' : '移出配置'}
        </button>
      ) : null}
      <p className="c-pub-action-status" aria-live="polite">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          interactive={interactive}
          status={status}
          unsupportedCard={state.card?.status === 'unsupported-card'}
        />
      </p>
    </div>
  );
}
