'use client';

// Local Preview owns the behavior; Registry pages receive these through slots.

import { ArrowUpCircle, CircleCheck, Clock3, CircleAlert, Pin, PinOff, Share2, Star, ChevronLeft } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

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
      {pending ? <LoadingIcon className="c-action-button__pending" /> : null}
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

function RegistryLoadingNotice() {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDismissed(true), 6000);
    return () => window.clearTimeout(timeout);
  }, []);
  if (dismissed) return null;
  return <WorkshopNotice floating role="status" title="正在加载公开目录" onDismiss={() => setDismissed(true)}>
    当前目录内容可以浏览，加载完成后即可检查并调整安装方案。
  </WorkshopNotice>;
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
        floating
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
      {loading ? <RegistryLoadingNotice /> : <WorkshopNotice
        floating
        role="status"
        title="当前目录已过期"
        tone="warning"
      >
        请刷新页面后再调整安装方案。
      </WorkshopNotice>}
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
 * 紧凑安装状态徽章。与操作区共享命令状态;完整版本与失败说明保留在
 * 可访问名称及悬停提示中,位置由卡片布局决定。
 */
export function DirectoryPackageIntentStatus({
  item,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
}>) {
  const { command, selection } = useWorkshopPreviewPackage(item.packageId);
  const model = presentDirectoryPackageInstall(selection, item.latestRelease.version);
  if (command.state.status !== 'failed' && !selection.unsupportedCard && model.statusText === '未安装') {
    return null;
  }
  const text = command.state.status !== 'failed' && model.statusText === '未安装'
    ? '当前角色卡版本暂不支持安装扩展'
    : installStatusText(model.statusText, selection, command.state.status);
  const switching = selection.actual && selection.proposed && selection.proposedVersion !== null
    && selection.actualVersion !== selection.proposedVersion;
  const planned = selection.actual !== selection.proposed || switching;
  const failed = command.state.status === 'failed';
  const Icon = failed || selection.unsupportedCard ? CircleAlert : planned ? Clock3 : CircleCheck;
  const shortText = failed ? '操作失败' : selection.unsupportedCard ? '暂不支持'
    : !selection.actual ? '待安装' : !selection.proposed ? '待卸载' : switching ? '待切换' : '已安装';
  return (
    <p className="c-pub-action-status" data-state={failed ? 'failed' : planned ? 'planned' : 'installed'} role="status" title={text} aria-label={text}>
      <Icon aria-hidden="true" className="c-pub-action-status__icon" />
      <span>{shortText}</span>
    </p>
  );
}

function CardPlaceholderButtons() {
  return <>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label="反馈" title="反馈功能暂未开放"><CircleAlert aria-hidden="true" /></button>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label="分享" title="分享功能暂未开放"><Share2 aria-hidden="true" /></button>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label="收藏" title="收藏功能暂未开放"><Star aria-hidden="true" /></button>
  </>;
}

/** 目录卡片的版本固定控件:Pin 图标按钮点开原生下拉,选中即固定该版本。 */
function PinVersionSelect({
  candidateDisabled,
  pinned,
  item,
  onPin,
}: Readonly<{
  candidateDisabled: boolean;
  pinned: boolean;
  item: ConsumerDirectoryItemV1;
  onPin(version: string): Promise<boolean>;
}>) {
  const [selectedVersion, setSelectedVersion] = useState('');
  return (
    <>
      <label className="sr-only" htmlFor={`package-version-${item.packageId}`}>
        固定 {item.latestRelease.displayName} 的版本
      </label>
      <span className="c-pub-pin-select" data-pinned={pinned}
        title={pinned ? '已固定版本，选择其他版本' : '固定版本'}>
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
  const revealInstallOnHover = !selection.actual && !selection.proposed && !selection.hardPinned
    && primary?.intent?.operation === 'add-unlocked' && command.state.status === 'idle';
  const actionBarRef = useRef<HTMLDivElement>(null);
  const leadingRef = useRef<HTMLDivElement>(null);
  const fullUtilitiesRef = useRef<HTMLSpanElement>(null);
  const pinRef = useRef<HTMLSpanElement>(null);
  const utilityToggleRef = useRef<HTMLButtonElement>(null);
  const utilityMenuRef = useRef<HTMLDivElement>(null);
  const [utilitiesCollapsed, setUtilitiesCollapsed] = useState(false);
  const [utilitiesOpen, setUtilitiesOpen] = useState(false);
  const actionLayoutKey = [primary?.label, ...secondaryActions.map((action) => action.label)].join('|');
  const focusStableControl = useCallback(() => {
    const target = pinRef.current?.querySelector<HTMLElement>('select:not(:disabled)')
      ?? leadingRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?? actionBarRef.current;
    target?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const bar = actionBarRef.current;
    const leading = leadingRef.current;
    const full = fullUtilitiesRef.current;
    const pin = pinRef.current;
    if (!bar || !leading || !full || !pin || typeof ResizeObserver === 'undefined') return;
    const desktop = window.matchMedia('(width > 40rem)');
    const measure = () => {
      if (bar.clientWidth === 0) return;
      const actions = Array.from(leading.children);
      const leadingGap = Number.parseFloat(getComputedStyle(leading).columnGap) || 0;
      const barGap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
      const utilityGap = Number.parseFloat(getComputedStyle(pin.parentElement!).columnGap) || 0;
      const leadingWidth = actions.reduce((width, action) => width + action.getBoundingClientRect().width, 0)
        + Math.max(0, actions.length - 1) * leadingGap;
      const utilityWidth = full.getBoundingClientRect().width + pin.getBoundingClientRect().width + utilityGap;
      pin.parentElement!.style.setProperty('--card-utility-items-width', `${full.getBoundingClientRect().width}px`);
      const collapsed = desktop.matches && leadingWidth + utilityWidth + barGap > bar.clientWidth;
      if (!collapsed && (document.activeElement === utilityToggleRef.current
        || utilityMenuRef.current?.contains(document.activeElement))) {
        focusStableControl();
      }
      setUtilitiesCollapsed(collapsed);
      if (!collapsed) setUtilitiesOpen(false);
    };
    const observer = new ResizeObserver(measure);
    [bar, leading, full, pin, ...Array.from(leading.children)].forEach((element) => observer.observe(element));
    desktop.addEventListener('change', measure);
    measure();
    return () => {
      observer.disconnect();
      desktop.removeEventListener('change', measure);
    };
  }, [actionLayoutKey, focusStableControl]);

  return (
    <div className="c-pub-card-action">
      <div
        ref={actionBarRef}
        className="c-pub-split-action c-pub-card-action-row"
        role="group"
        tabIndex={-1}
        aria-label={`${item.latestRelease.displayName} 安装方案`}
        aria-busy={pending}
      >
        <div className="c-pub-card-leading" ref={leadingRef}>
        {pending && primary?.intent == null ? <LoadingIcon className="c-pub-card-action__spinner" /> : null}
        {primary?.intent != null ? <button
          className="c-button c-action-button"
          data-reveal-on-hover={revealInstallOnHover || undefined}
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
        </button> : null}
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
        </div>
        <span className="c-pub-card-utilities">
          <span className="c-pub-card-placeholders"
            data-collapsed={utilitiesCollapsed || undefined} aria-hidden={utilitiesCollapsed || undefined}>
            <span className="c-pub-card-placeholder-items" ref={fullUtilitiesRef}><CardPlaceholderButtons /></span>
          </span>
          <Popover open={utilitiesCollapsed && utilitiesOpen} onOpenChange={setUtilitiesOpen}>
            <span className="c-pub-card-utility-toggle-slot" data-visible={utilitiesCollapsed}
              aria-hidden={!utilitiesCollapsed || undefined}>
            <PopoverTrigger asChild>
              <button className="c-button c-button--ghost c-pub-card-utility-toggle" type="button"
                ref={utilityToggleRef}
                disabled={!utilitiesCollapsed}
                aria-label={utilitiesOpen ? '收起更多卡片操作' : '展开更多卡片操作'}>
                <ChevronLeft aria-hidden="true" />
              </button>
            </PopoverTrigger>
            </span>
            <PopoverContent side="left" align="center" sideOffset={4}
              ref={utilityMenuRef}
              onCloseAutoFocus={(event) => {
                if (!utilitiesCollapsed) {
                  event.preventDefault();
                  focusStableControl();
                }
              }}
              className="c-pub-card-utility-menu" aria-label="更多卡片操作">
              <CardPlaceholderButtons />
            </PopoverContent>
          </Popover>
          <span className="c-pub-card-pin" ref={pinRef}>
            <PinVersionSelect
            candidateDisabled={candidateDisabled}
            pinned={selection.hardPinned}
            item={item}
            key={command.state.successToken}
            onPin={(version) => command.execute({ operation: 'pin', version })}
            />
          </span>
        </span>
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
        {primary?.intent == null ? null : (
          <button
            className="c-button c-action-button"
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
            className={`${secondaryActionClassName(action, 'md')} c-action-button`}
            aria-busy={pending && primary?.intent == null}
            title={pending && primary?.intent == null ? '正在更新安装方案' : undefined}
            type="button"
            disabled={
              packageInstallIntentNeedsSupportedCard(action.intent)
                ? candidateDisabled
                : disabled
            }
            onClick={() => void command.execute(action.intent)}
          >
            <ActionGlyph icon={action.icon} pending={pending && primary?.intent == null} />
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
          className="c-button c-button--ghost c-action-button"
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
