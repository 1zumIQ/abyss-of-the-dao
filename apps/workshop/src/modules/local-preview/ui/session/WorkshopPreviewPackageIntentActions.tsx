'use client';

// Local Preview owns the behavior; Registry pages receive these through slots.

import { ArrowUpCircle, Pin, PinOff } from 'lucide-react';
import { useState } from 'react';

import {
  useWorkshopPreviewPackage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import type { ConsumerDirectoryItemV1 } from '@/modules/registry/domain/public-index-query';
import type {
  ConsumerRegistryStatusProps,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  presentWorkshopRegistryFailureCategory,
} from '@/modules/registry/ui/client/registry-failure-presentation';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';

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
export type { ConsumerPackageSelection };

const ACTION_GLYPHS = {
  pin: Pin,
  'pin-off': PinOff,
  update: ArrowUpCircle,
} as const;

function ActionGlyph({ icon, pending = false }: Readonly<{
  icon: PackageInstallActionIcon | null;
  pending?: boolean;
}>) {
  const Glyph = icon === null ? null : ACTION_GLYPHS[icon];
  return (
    <>
      {Glyph === null ? null : <Glyph aria-hidden className="c-button__glyph" />}
      {pending ? <LoadingIcon className="c-pub-install-action__spinner" /> : null}
    </>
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

export function PackageIntentRegistryStatus({
  failureCategory,
  failureId,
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
          <RefreshActionButton label="重试公开目录" onClick={onRetry} />
        )}
        role="alert"
        title={failure.title}
        tone="error"
      >
        {failure.description} 安装调整已暂停。
        <WorkshopFailureDetails failureId={failureId} code="WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE" />
      </WorkshopNotice>
    );
  }
  const loading = status === 'loading';
  return (
    <>
      <WorkshopNotice
        role="status"
        title={loading ? '正在加载公开目录' : '当前目录已过期'}
        tone={loading ? 'info' : 'warning'}
      >
        {loading
          ? '当前目录内容可以浏览，加载完成后即可检查并调整安装方案。'
          : '请刷新页面后再调整安装方案。'}
      </WorkshopNotice>
      {loading ? (
        <noscript>
          <WorkshopNotice title="当前目录内容可以浏览">
            启用 JavaScript 后可检查并调整安装方案。
          </WorkshopNotice>
        </noscript>
      ) : null}
    </>
  );
}

/**
 * 卡片操作区下方的安装状态。与操作区组件共享同一命令状态存储;
 * 「未安装」等已被主按钮完整表达的稳定态不再重复渲染,
 * 仅在命令失败、方案存在切换/卸载/固定或不支持提示时呈现。
 */
export function DirectoryPackageIntentStatus({
  item,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
}>) {
  const { command, selection } = useWorkshopPreviewPackage(item.packageId);
  const model = presentDirectoryPackageInstall(selection, item.latestRelease.version);
  if (command.state.status !== 'failed' && !selection.unsupportedCard) {
    // 复合方案(将切换/将卸载)不被主按钮完整表达,始终保留状态行。
    const simple = !model.statusText.includes('，');
    const mirroredByPrimary = model.primary !== null
      && model.primary.intent === null
      && model.primary.disabled;
    if (simple && (model.statusText === '未安装' || mirroredByPrimary)) {
      return null;
    }
  }
  const text = command.state.status !== 'failed' && model.statusText === '未安装'
    ? '当前角色卡版本暂不支持安装扩展'
    : installStatusText(model.statusText, selection, command.state.status);
  return (
    <p className="c-pub-action-status" role="status" title={text}>
      {text}
    </p>
  );
}

/** 目录卡片的版本固定控件:Pin 图标按钮点开原生下拉,选中即固定该版本。 */
function PinVersionSelect({
  candidateDisabled,
  item,
  onPin,
}: Readonly<{
  candidateDisabled: boolean;
  item: ConsumerDirectoryItemV1;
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

/** 目录卡片操作区:主安装按钮(失败时变为「重试」)+ 次操作 + Pin 固定按钮。 */
export function DirectoryPackageIntentAction({
  item,
  interactive,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
  interactive: boolean;
}>) {
  const { command, selection } = useWorkshopPreviewPackage(item.packageId);
  const model = presentDirectoryPackageInstall(selection, item.latestRelease.version);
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
  const secondaryActions = [
    ...retryAlternates(model, primary?.intent ?? null),
    ...model.secondary,
  ];

  return (
    <div className="c-pub-card-action">
      <div
        className="c-pub-split-action"
        role="group"
        aria-label={`${item.latestRelease.displayName} 安装方案`}
        aria-busy={pending}
      >
        <button
          className="c-button c-pub-install-action"
          aria-busy={pending}
          title={pending ? '正在更新安装方案' : primary?.label}
          type="button"
          disabled={primaryDisabled}
          onClick={() => {
            if (primary?.intent != null) void command.execute(primary.intent);
          }}
        >
          <ActionGlyph icon={primary?.icon ?? null} pending={pending} />
          <span className="c-pub-split-action__label">{primary?.label}</span>
        </button>
        {secondaryActions.map((action) => (
          <button
            key={action.label}
            className={secondaryActionClassName(action, 'sm')}
            type="button"
            disabled={
              packageInstallIntentNeedsSupportedCard(action.intent)
                ? candidateDisabled
                : disabled
            }
            onClick={() => void command.execute(action.intent)}
          >
            <ActionGlyph icon={action.icon} />
            <span className="c-pub-split-action__label">{action.label}</span>
          </button>
        ))}
        <PinVersionSelect
          candidateDisabled={candidateDisabled}
          item={item}
          key={command.state.successToken}
          onPin={(version) => command.execute({ operation: 'pin', version })}
        />
      </div>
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
  const { command, selection } = useWorkshopPreviewPackage(packageId);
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
            className="c-button c-button--lg c-pub-install-action"
            aria-busy={pending}
            title={pending ? '正在更新安装方案' : undefined}
            type="button"
            disabled={primaryDisabled}
            onClick={() => {
              if (primary.intent != null) void command.execute(primary.intent);
            }}
          >
            <ActionGlyph icon={primary.icon} pending={pending} />
            <span>{primary.label}</span>
          </button>
        )}
        {model.secondary.map((action) => (
          <button
            key={action.label}
            className={`${secondaryActionClassName(action, 'md')} c-pub-install-action`}
            aria-busy={pending && primary === null}
            title={pending && primary === null ? '正在更新安装方案' : undefined}
            type="button"
            disabled={
              packageInstallIntentNeedsSupportedCard(action.intent)
                ? candidateDisabled
                : disabled
            }
            onClick={() => void command.execute(action.intent)}
          >
            <ActionGlyph icon={action.icon} pending={pending && primary === null} />
            <span>{action.label}</span>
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
  const { command, selection } = useWorkshopPreviewPackage(packageId);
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
          className="c-button c-button--ghost c-pub-install-action"
          aria-busy={pending}
          title={pending ? '正在更新安装方案' : undefined}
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
          <ActionGlyph icon={null} pending={pending} />
          <span>{retrying ? '重试' : (removing ? '撤销卸载' : '卸载')}</span>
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
