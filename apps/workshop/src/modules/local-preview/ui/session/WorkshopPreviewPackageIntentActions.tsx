'use client';

// Local Preview owns the behavior; Registry pages receive these through slots.

import {
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  useWorkshopPreviewClient,
  useWorkshopPreviewPackageSelection,
  type WorkshopPreviewPackageIntent,
  type WorkshopPreviewPackageSelection,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import type { WorkshopPreviewWorkerViewStateV4 } from '@/modules/local-preview/worker';
import type { ConsumerDirectoryItemV2 } from '@/modules/registry/domain/public-index-query';
import type {
  ConsumerRegistryStatusProps,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  presentWorkshopRegistryFailureCategory,
} from '@/modules/registry/ui/client/registry-failure-presentation';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

type PackageNode = WorkshopPreviewWorkerViewStateV4['projection']['graph']['nodes'][number];
type PackageIntentCommandStatus = 'idle' | 'pending' | 'failed';

type PackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: PackageIntentCommandStatus;
}>;

const INITIAL_COMMAND_STATE: PackageIntentCommandState = Object.freeze({
  lastIntent: null,
  status: 'idle',
});

export type ConsumerPackageSelection = Omit<
  WorkshopPreviewPackageSelection,
  'unsupportedCard'
>;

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
  return `${actual}，${proposed}`;
}

function usePackageIntentCommand(packageId: string) {
  const { actions } = useWorkshopPreviewClient();
  const [state, setState] = useState(INITIAL_COMMAND_STATE);
  const pendingRef = useRef(false);
  const execute = useCallback(async (
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean> => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setState(Object.freeze({ lastIntent: intent, status: 'pending' }));
    try {
      const succeeded = await actions.setPackageIntent(packageId, intent);
      setState(Object.freeze({
        lastIntent: intent,
        status: succeeded ? 'idle' : 'failed',
      }));
      return succeeded;
    } catch {
      setState(Object.freeze({ lastIntent: intent, status: 'failed' }));
      return false;
    } finally {
      pendingRef.current = false;
    }
  }, [actions, packageId]);
  const retry = useCallback((): Promise<boolean> => {
    if (state.status !== 'failed' || state.lastIntent === null) {
      return Promise.resolve(false);
    }
    return execute(state.lastIntent);
  }, [execute, state]);
  return { execute, retry, state } as const;
}

function PackageIntentCommandFeedback({
  onRetry,
  state,
}: Readonly<{
  onRetry(): void;
  state: PackageIntentCommandState;
}>) {
  const pending = state.status === 'pending';
  return (
    <span
      role="status"
      aria-atomic="true"
      aria-live="polite"
    >
      {pending ? '正在调整本地方案…' : null}
      {state.status === 'failed' ? (
        <>
          未能更新本地方案。
          {' '}
          <button
            className="c-button c-button--ghost c-button--sm"
            type="button"
            onClick={onRetry}
          >
            重试调整
          </button>
        </>
      ) : null}
    </span>
  );
}

function CatalogActionNote({
  unsupportedCard,
}: Readonly<{
  unsupportedCard: boolean;
}>) {
  if (unsupportedCard) return <span>当前角色卡版本暂不支持调整扩展</span>;
  return null;
}

export function PackageIntentRegistryStatus({
  failureCategory,
  interactive,
  onRetry,
  status,
}: ConsumerRegistryStatusProps) {
  if (status === 'not-found' || (status === 'ready' && interactive)) {
    return null;
  }
  if (status === 'failed') {
    const failure = presentWorkshopRegistryFailureCategory(failureCategory);
    return (
      <WorkshopNotice
        action={(
          <button
            className="c-button c-button--outline c-button--sm"
            type="button"
            onClick={onRetry}
          >
            重试公开目录
          </button>
        )}
        role="alert"
        title={failure.title}
        tone="error"
      >
        {failure.description} 本地方案调整已暂停。
      </WorkshopNotice>
    );
  }
  const loading = status === 'loading';
  return (
    <WorkshopNotice
      role="status"
      title={loading ? '当前目录内容可以浏览' : '目录快照已过期'}
      tone={loading ? 'info' : 'warning'}
    >
      {loading
        ? '启用 JavaScript 后可检查并调整本地方案。'
        : '请刷新页面后再调整本地方案。'}
    </WorkshopNotice>
  );
}

export function DirectoryPackageIntentAction({
  item,
  interactive,
}: Readonly<{
  item: ConsumerDirectoryItemV2;
  interactive: boolean;
}>) {
  const selection = useWorkshopPreviewPackageSelection(item.packageId);
  const command = usePackageIntentCommand(item.packageId);
  const [selectedVersion, setSelectedVersion] = useState('');
  const addUnlocked = selection.intent?.operation === 'add-unlocked';
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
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
    mainLabel = '改为自动选择版本';
  } else if (addUnlocked) {
    mainLabel = '已加入，自动选择版本';
  } else if (selection.actual) {
    mainLabel = `已安装 v${selection.actualVersion ?? '未知'}`;
  } else if (selection.proposed) {
    mainLabel = selection.proposedVersion === null
      ? '已加入，版本待检查'
      : `已加入 v${selection.proposedVersion}`;
  } else {
    mainIntent = { operation: 'add-unlocked' };
    mainLabel = '加入预览';
  }

  return (
    <div className="c-pub-card-action">
      <div
        className="c-pub-split-action"
        role="group"
        aria-label={`${item.latestRelease.displayName} 本地方案`}
        aria-busy={pending}
      >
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
            if (mainIntent !== null) {
              void command.execute(mainIntent).then((succeeded) => {
                if (succeeded) setSelectedVersion('');
              });
            }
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
            setSelectedVersion(version);
            if (version) {
              void command.execute({ operation: 'pin', version }).then((succeeded) => {
                if (succeeded) {
                  setSelectedVersion((current) => (
                    current === version ? '' : current
                  ));
                }
              });
            }
          }}
        >
          <option value="">锁定版本…</option>
          {item.recentAvailableVersions.map((version) => (
            <option key={version} value={version}>v{version}</option>
          ))}
        </select>
      </div>
      <p className="c-pub-action-status">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          unsupportedCard={selection.unsupportedCard}
        />
        <PackageIntentCommandFeedback
          state={command.state}
          onRetry={() => {
            void command.retry().then((succeeded) => {
              if (succeeded) setSelectedVersion('');
            });
          }}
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
}: Readonly<{
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  interactive: boolean;
}>) {
  const selection = useWorkshopPreviewPackageSelection(packageId);
  const command = usePackageIntentCommand(packageId);
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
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
          onClick={() => void command.execute(
            selection.actual
              ? { operation: 'clear' }
              : { operation: 'add-unlocked' },
          )}
        >
          改为自动选择版本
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
          onClick={() => void command.execute({ operation: 'pin', version })}
        >
          {selection.actual || selection.proposed
            ? `切换到 v${version}`
            : `加入 v${version}`}
        </button>
      );
    }
  }

  return (
    <div className="c-pub-release-actions">
      <div
        className="c-pub-release-actions__buttons"
        role="group"
        aria-label="此版本的本地方案"
        aria-busy={pending}
      >
        {primary}
        {availability === 'available' && selected && !selection.hardPinned ? (
          <button
            className="c-button c-button--outline"
            type="button"
            disabled={candidateDisabled}
            onClick={() => void command.execute({ operation: 'pin', version })}
          >
            锁定此版本
          </button>
        ) : null}
        {selection.actual ? (
          <button
            className="c-button c-button--ghost"
            type="button"
            disabled={disabled}
            onClick={() => void command.execute({
              operation: removing ? 'clear' : 'remove',
            })}
          >
            {removing ? '撤销移除' : '移出配置'}
          </button>
        ) : selection.proposed ? (
          <button
            className="c-button c-button--ghost"
            type="button"
            disabled={disabled}
            onClick={() => void command.execute({ operation: 'clear' })}
          >
            取消加入
          </button>
        ) : null}
      </div>
      <p className="c-pub-action-status">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          unsupportedCard={selection.unsupportedCard}
        />
        <PackageIntentCommandFeedback
          state={command.state}
          onRetry={() => void command.retry()}
        />
      </p>
    </div>
  );
}

export function UnavailablePackageIntentActions({
  packageId,
  interactive,
}: Readonly<{
  packageId: string;
  interactive: boolean;
}>) {
  const selection = useWorkshopPreviewPackageSelection(packageId);
  const command = usePackageIntentCommand(packageId);
  const pending = command.state.status === 'pending';
  const removing = selection.intent?.operation === 'remove';
  return (
    <div
      className="c-pub-release-actions"
      role="group"
      aria-label="此扩展的本地方案"
      aria-busy={pending}
    >
      {selection.actual ? (
        <button
          className="c-button c-button--ghost"
          type="button"
          disabled={!interactive || pending}
          onClick={() => void command.execute({
            operation: removing ? 'clear' : 'remove',
          })}
        >
          {removing ? '撤销移除' : '移出配置'}
        </button>
      ) : null}
      <p className="c-pub-action-status">
        <span>{describeConsumerPackageSelection(selection)}</span>
        <CatalogActionNote
          unsupportedCard={selection.unsupportedCard}
        />
        <PackageIntentCommandFeedback
          state={command.state}
          onRetry={() => void command.retry()}
        />
      </p>
    </div>
  );
}
