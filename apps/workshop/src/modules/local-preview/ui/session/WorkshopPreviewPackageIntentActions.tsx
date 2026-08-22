'use client';

// Local Preview owns the behavior; Registry pages receive these through slots.

import {
  useCallback,
  useRef,
  useState,
} from 'react';

import {
  useWorkshopPreviewClient,
  useWorkshopPreviewPackageSelection,
  type WorkshopPreviewPackageIntent,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import type { WorkshopPreviewWorkerViewState } from '@/modules/local-preview/worker';
import type { ConsumerDirectoryItemV2 } from '@/modules/registry/domain/public-index-query';
import type {
  ConsumerRegistryStatusProps,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  presentWorkshopRegistryFailureCategory,
} from '@/modules/registry/ui/client/registry-failure-presentation';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import {
  describePackageInstallState,
  packageInstallIntentNeedsSupportedCard,
  presentDirectoryPackageInstall,
  presentReleasePackageInstall,
  type ConsumerPackageSelection,
  type PackageInstallSecondaryAction,
} from './package-install-model';
import styles from './package-intent-actions.module.css';

type PackageNode = WorkshopPreviewWorkerViewState['projection']['graph']['nodes'][number];
type PackageIntentCommandStatus = 'idle' | 'pending' | 'failed';

type PackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: PackageIntentCommandStatus;
}>;

const INITIAL_COMMAND_STATE: PackageIntentCommandState = Object.freeze({
  lastIntent: null,
  status: 'idle',
});

export type { ConsumerPackageSelection };

export function selectConsumerPackageSelection(
  state: WorkshopPreviewWorkerViewState,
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
      {pending ? '正在更新安装方案…' : null}
      {state.status === 'failed' ? (
        <>
          更新失败。
          {' '}
          <button
            className="c-button c-button--ghost c-button--sm"
            type="button"
            onClick={onRetry}
          >
            重试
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
  if (unsupportedCard) return <span>当前角色卡版本暂不支持安装扩展</span>;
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
        {failure.description} 安装调整已暂停。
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
        ? '启用 JavaScript 后可检查并调整安装方案。'
        : '请刷新页面后再调整安装方案。'}
    </WorkshopNotice>
  );
}

function secondaryActionClassName(
  action: PackageInstallSecondaryAction,
  size: 'sm' | 'md',
): string {
  const tone = action.tone === 'outline'
    ? 'c-button--outline'
    : 'c-button--ghost';
  return `c-button ${tone}${size === 'sm' ? ' c-button--sm' : ''}`;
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
  const model = presentDirectoryPackageInstall(selection);
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
  const primary = model.primary;
  const primaryDisabled = primary === null
    || primary.disabled
    || primary.intent === null
    || disabled
    || (
      primary.intent !== null
      && packageInstallIntentNeedsSupportedCard(primary.intent)
      && candidateDisabled
    );

  return (
    <div className="c-pub-card-action">
      <div
        className="c-pub-split-action"
        role="group"
        aria-label={`${item.latestRelease.displayName} 安装方案`}
        aria-busy={pending}
      >
        <button
          className="c-button c-pub-split-action__main"
          type="button"
          disabled={primaryDisabled}
          onClick={() => {
            if (primary?.intent != null) {
              void command.execute(primary.intent).then((succeeded) => {
                if (succeeded) setSelectedVersion('');
              });
            }
          }}
        >
          {primary?.label}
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
      {model.secondary.map((action) => (
        <button
          key={action.label}
          className={`${secondaryActionClassName(action, 'sm')} ${styles.secondaryAction}`}
          type="button"
          disabled={disabled}
          onClick={() => {
            void command.execute(action.intent).then((succeeded) => {
              if (succeeded) setSelectedVersion('');
            });
          }}
        >
          {action.label}
        </button>
      ))}
      <p className="c-pub-action-status">
        <span>{model.statusText}</span>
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
  const model = presentReleasePackageInstall(selection, { version, availability });
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
  const primary = model.primary;
  const primaryDisabled = primary === null
    || primary.disabled
    || primary.intent === null
    || (
      packageInstallIntentNeedsSupportedCard(primary.intent)
        ? candidateDisabled
        : disabled
    );

  return (
    <div className="c-pub-release-actions">
      <div
        className="c-pub-release-actions__buttons"
        role="group"
        aria-label="此版本的安装方案"
        aria-busy={pending}
      >
        {primary === null ? null : (
          <button
            className="c-button c-button--lg"
            type="button"
            disabled={primaryDisabled}
            onClick={() => {
              if (primary.intent != null) void command.execute(primary.intent);
            }}
          >
            {primary.label}
          </button>
        )}
        {model.secondary.map((action) => (
          <button
            key={action.label}
            className={secondaryActionClassName(action, 'md')}
            type="button"
            disabled={
              packageInstallIntentNeedsSupportedCard(action.intent)
                ? candidateDisabled
                : disabled
            }
            onClick={() => void command.execute(action.intent)}
          >
            {action.label}
          </button>
        ))}
      </div>
      <p className="c-pub-action-status">
        <span>{model.statusText}</span>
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
      aria-label="此扩展的安装方案"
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
          {removing ? '撤销卸载' : '卸载'}
        </button>
      ) : null}
      <p className="c-pub-action-status">
        <span>{describePackageInstallState(selection)}</span>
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
