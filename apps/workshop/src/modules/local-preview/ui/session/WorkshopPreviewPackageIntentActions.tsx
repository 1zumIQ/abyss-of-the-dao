'use client';

// Local Preview owns the behavior; Registry pages receive these through slots.

import { Pin, PinOff } from 'lucide-react';
import { useState } from 'react';

import type { WorkshopPreviewWorkerViewState } from '@/modules/local-preview/worker';
import {
  useWorkshopPreviewPackageSelection,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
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
  installStatusText,
  packageInstallIntentNeedsSupportedCard,
  presentDirectoryPackageInstall,
  presentReleasePackageInstall,
  primaryWithRetry,
  retryAlternates,
  type ConsumerPackageSelection,
  type PackageInstallActionIcon,
  type PackageInstallSecondaryAction,
} from './package-install-model';
import {
  usePackageIntentCommand,
} from './package-intent-command-store';
import styles from './package-intent-actions.module.css';

type PackageNode =
  WorkshopPreviewWorkerViewState['projection']['graph']['nodes'][number];

export type { ConsumerPackageSelection };

const ACTION_GLYPHS = {
  pin: Pin,
  'pin-off': PinOff,
} as const;

function ActionGlyph({ icon }: Readonly<{ icon: PackageInstallActionIcon | null }>) {
  if (icon === null) return null;
  const Glyph = ACTION_GLYPHS[icon];
  return <Glyph aria-hidden className="c-button__glyph" />;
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

/**
 * 卡片标题行右端的安装状态。与操作区组件共享同一命令状态存储,
 * 命令进行中/失败时给出瞬态反馈,其余展示安装方案状态。
 */
export function DirectoryPackageIntentStatus({
  item,
}: Readonly<{
  item: ConsumerDirectoryItemV2;
}>) {
  const selection = useWorkshopPreviewPackageSelection(item.packageId);
  const command = usePackageIntentCommand(item.packageId);
  const model = presentDirectoryPackageInstall(selection);
  const text = installStatusText(
    model.statusText,
    selection,
    command.state.status,
  );
  return (
    <span className="c-pub-card__status" role="status" title={text}>
      {text}
    </span>
  );
}

/** 目录卡片的版本固定控件:Pin 图标按钮点开原生下拉,选中即固定该版本。 */
function PinVersionSelect({
  candidateDisabled,
  item,
  onPin,
}: Readonly<{
  candidateDisabled: boolean;
  item: ConsumerDirectoryItemV2;
  onPin(version: string): Promise<boolean>;
}>) {
  const [selectedVersion, setSelectedVersion] = useState('');
  return (
    <>
      <label className="sr-only" htmlFor={`package-version-${item.packageId}`}>
        固定 {item.latestRelease.displayName} 的版本
      </label>
      <span className="c-pub-pin-select">
        <Pin aria-hidden="true" className="c-pub-pin-select__glyph" />
        <select
          className="c-pub-pin-select__control"
          id={`package-version-${item.packageId}`}
          value={selectedVersion}
          disabled={candidateDisabled}
          onChange={(event) => {
            const version = event.currentTarget.value;
            setSelectedVersion(version);
            if (version) void onPin(version);
          }}
        >
          <option value="">固定版本…</option>
          {item.recentAvailableVersions.map((version) => (
            <option key={version} value={version}>v{version}</option>
          ))}
        </select>
      </span>
    </>
  );
}

/** 目录卡片操作区:主安装按钮(失败时变为「重试」)+ Pin 固定按钮 + 次操作。 */
export function DirectoryPackageIntentAction({
  item,
  interactive,
}: Readonly<{
  item: ConsumerDirectoryItemV2;
  interactive: boolean;
}>) {
  const selection = useWorkshopPreviewPackageSelection(item.packageId);
  const command = usePackageIntentCommand(item.packageId);
  const model = presentDirectoryPackageInstall(selection);
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
  const primary = primaryWithRetry(
    model,
    command.state.lastIntent,
    command.state.status,
  );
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
            if (primary?.intent != null) void command.execute(primary.intent);
          }}
        >
          <ActionGlyph icon={primary?.icon ?? null} />
          {primary?.label}
        </button>
        <PinVersionSelect
          candidateDisabled={candidateDisabled}
          item={item}
          key={command.state.successToken}
          onPin={(version) => command.execute({ operation: 'pin', version })}
        />
      </div>
      {[...retryAlternates(model, primary?.intent ?? null), ...model.secondary]
        .map((action) => (
          <button
            key={action.label}
            className={`${secondaryActionClassName(action, 'sm')} ${styles.secondaryAction}`}
            type="button"
            disabled={
              packageInstallIntentNeedsSupportedCard(action.intent)
                ? candidateDisabled
                : disabled
            }
            onClick={() => void command.execute(action.intent)}
          >
            <ActionGlyph icon={action.icon} />
            {action.label}
          </button>
        ))}
    </div>
  );
}

/** 包详情 hero 操作区:主按钮(失败时变为「重试」)+ 次操作 + 状态行。 */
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
  const primary = primaryWithRetry(
    model,
    command.state.lastIntent,
    command.state.status,
  );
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
            <ActionGlyph icon={primary.icon} />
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
            <ActionGlyph icon={action.icon} />
            {action.label}
          </button>
        ))}
      </div>
      <p className="c-pub-action-status" role="status">
        {installStatusText(
          model.statusText,
          selection,
          command.state.status,
        )}
      </p>
    </div>
  );
}

/** 不可安装版本的操作区:唯一 ghost 按钮兼作命令失败后的「重试」入口。 */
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
  const retrying = command.state.status === 'failed'
    && command.state.lastIntent !== null;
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
          onClick={() => {
            if (retrying) {
              void command.retry();
              return;
            }
            void command.execute({
              operation: removing ? 'clear' : 'remove',
            });
          }}
        >
          {retrying ? '重试' : (removing ? '撤销卸载' : '卸载')}
        </button>
      ) : null}
      <p className="c-pub-action-status" role="status">
        {installStatusText(
          describePackageInstallState(selection),
          selection,
          command.state.status,
        )}
      </p>
    </div>
  );
}
