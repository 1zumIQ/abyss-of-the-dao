'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { packageInstallMessages } from '@/modules/local-preview/ui/session/package-install-messages';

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
import { useToast } from '@daoyuan/ui/toast';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopCopyErrorButton } from '@/modules/shell/ui/WorkshopCopyErrorButton';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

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

const REGISTRY_LOADING_TOAST_ID = 'workshop-registry-loading';
const REGISTRY_FAILED_TOAST_ID = 'workshop-registry-failed';
const REGISTRY_STALE_TOAST_ID = 'workshop-registry-status-stale';

export function PackageIntentRegistryStatus({
  failureCategory,
  failureId,
  interactive,
  onRetry,
  status,
}: ConsumerRegistryStatusProps) {
  const t = useTranslations(packageInstallMessages);
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const loading = status === 'loading';
  const failed = status === 'failed';
  const hidden = status === 'not-found' || (status === 'ready' && interactive);
  const stale = !loading && !failed && !hidden;

  useEffect(() => {
    if (loading) {
      showToast({
        id: REGISTRY_LOADING_TOAST_ID,
        message: t("loading_public_directory"),
        description: t("you_can_browse_current_directory_content_installation_plans_can_be_che"),
        tone: 'info',
        duration: 6000,
      });
    } else {
      closeToast(REGISTRY_LOADING_TOAST_ID);
    }
  }, [loading, t, showToast, closeToast]);

  useEffect(() => {
    if (failed) {
      const failure = presentWorkshopRegistryFailureCategory(failureCategory, locale);
      showToast({
        id: REGISTRY_FAILED_TOAST_ID,
        message: failure.title,
        description: `${failure.description} ${t("installation_adjustments_paused")}`,
        tone: 'error',
        persistent: true,
        actions: <>
          <RefreshActionButton label={t("retry_public_directory")} size="icon-sm" onClick={onRetry} />
          <WorkshopCopyErrorButton failure={{ failureId, code: 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' }} />
        </>,
      });
    } else {
      closeToast(REGISTRY_FAILED_TOAST_ID);
    }
  }, [failed, failureCategory, failureId, locale, t, onRetry, showToast, closeToast]);

  useEffect(() => {
    if (stale) {
      showToast({
        id: REGISTRY_STALE_TOAST_ID,
        message: t("current_directory_expired"),
        description: t("refresh_the_page_before_adjusting_the_installation_plan"),
        tone: 'warning',
        persistent: true,
      });
    } else {
      closeToast(REGISTRY_STALE_TOAST_ID);
    }
  }, [stale, t, showToast, closeToast]);

  useEffect(() => () => {
    closeToast(REGISTRY_LOADING_TOAST_ID);
    closeToast(REGISTRY_FAILED_TOAST_ID);
    closeToast(REGISTRY_STALE_TOAST_ID);
  }, [closeToast]);

  return loading ? (
    <noscript>
      <WorkshopNotice title={t("current_directory_content_can_be_browsed")}>
        {t("enable_javascript_to_check_and_adjust_installation_plans")}</WorkshopNotice>
    </noscript>
  ) : null;
}

/**
 * Compact installation status shares command state with actions. Accessible names and hints retain full version
 * and failure details; card layout owns placement.
 */
export function DirectoryPackageIntentStatus({
  item,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
}>) {
  const t = useTranslations(packageInstallMessages);
  const { locale } = useLocale();
  const { command, selection } = useWorkshopPreviewPackage(item.packageId);
  const model = presentDirectoryPackageInstall(selection, item.latestRelease.version, locale);
  if (command.state.status !== 'failed' && !selection.unsupportedCard && (!selection.actual && !selection.proposed)) {
    return null;
  }
  const text = command.state.status !== 'failed' && (!selection.actual && !selection.proposed)
    ? t("this_character_card_version_does_not_support_installing_extensions")
    : installStatusText(model.statusText, selection, command.state.status, locale);
  const switching = selection.actual && selection.proposed && selection.proposedVersion !== null
    && selection.actualVersion !== selection.proposedVersion;
  const planned = selection.actual !== selection.proposed || switching;
  const failed = command.state.status === 'failed';
  const Icon = failed || selection.unsupportedCard ? CircleAlert : planned ? Clock3 : CircleCheck;
  const shortText = failed ? t("action_failed") : selection.unsupportedCard ? t("unsupported")
    : !selection.actual ? t("pending_installation") : !selection.proposed ? t("pending_removal") : switching ? t("pending_switch") : t("installed");
  return (
    <p className="c-pub-action-status" data-state={failed ? 'failed' : planned ? 'planned' : 'installed'} role="status" title={text} aria-label={text}>
      <Icon aria-hidden="true" className="c-pub-action-status__icon" />
      <span>{shortText}</span>
    </p>
  );
}

function CardPlaceholderButtons() {
  const t = useTranslations(packageInstallMessages);
  return <>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label={t("feedback")} title={t("feedback_is_not_available_yet")}><CircleAlert aria-hidden="true" /></button>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label={t("share")} title={t("sharing_is_not_available_yet")}><Share2 aria-hidden="true" /></button>
    <button className="c-button c-button--ghost c-pub-card-placeholder" type="button" disabled aria-label={t("favorite")} title={t("favorites_are_not_available_yet")}><Star aria-hidden="true" /></button>
  </>;
}

/** The card pin icon opens a native select; choosing a version pins it. */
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
  const t = useTranslations(packageInstallMessages);
  const [selectedVersion, setSelectedVersion] = useState('');
  return (
    <>
      <label className="sr-only" htmlFor={`package-version-${item.packageId}`}>
        {t("pin")} {item.latestRelease.displayName} {t("version_246")}</label>
      <span className="c-pub-pin-select" data-pinned={pinned}
        title={pinned ? t("version_pinned_choose_another_version") : t("pin_version")}>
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
          <option value="">{t("pin_version_249")}</option>
          {item.recentAvailableVersions.map((version) => (
            <option key={version} value={version}>v{version}</option>
          ))}
        </select>
      </span>
    </>
  );
}

/** Directory actions: primary install or retry, secondary action, and version pin. */
export function DirectoryPackageIntentAction({
  item,
  interactive,
}: Readonly<{
  item: ConsumerDirectoryItemV1;
  interactive: boolean;
}>) {
  const t = useTranslations(packageInstallMessages);
  const { locale } = useLocale();
  const { command, selection } = useWorkshopPreviewPackage(item.packageId);
  const model = presentDirectoryPackageInstall(selection, item.latestRelease.version, locale);
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
  const primary = primaryWithRetry(
    model,
    command.state.lastIntent,
    command.state.status,
    locale,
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
        aria-label={t("value_installation_plan", { value1: item.latestRelease.displayName })}
        aria-busy={pending}
      >
        <div className="c-pub-card-leading" ref={leadingRef}>
        {pending && primary?.intent == null ? <LoadingIcon className="c-pub-card-action__spinner" /> : null}
        {primary?.intent != null ? <button
          className="c-button c-action-button"
          data-reveal-on-hover={revealInstallOnHover || undefined}
          aria-busy={pending}
          title={pending ? t("updating_installation_plan") : primary?.label}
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
                aria-label={utilitiesOpen ? t("collapse_additional_card_actions") : t("expand_additional_card_actions")}>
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
              className="c-pub-card-utility-menu" aria-label={t("additional_card_actions")}>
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

/** Package hero actions: primary action or retry, secondary action, and status row. */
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
  const t = useTranslations(packageInstallMessages);
  const { locale } = useLocale();
  const { command, selection } = useWorkshopPreviewPackage(packageId);
  const model = presentReleasePackageInstall(selection, { version, availability }, locale);
  const pending = command.state.status === 'pending';
  const disabled = !interactive || pending;
  const candidateDisabled = disabled || selection.unsupportedCard;
  const primary = primaryWithRetry(
    model,
    command.state.lastIntent,
    command.state.status,
    locale,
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
        aria-label={t("installation_plan_for_this_version")}
        aria-busy={pending}
      >
        {primary?.intent == null ? null : (
          <button
            className="c-button c-action-button"
            aria-busy={pending}
            title={pending ? t("updating_installation_plan") : undefined}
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
            title={pending && primary?.intent == null ? t("updating_installation_plan") : undefined}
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
          locale,
        )}
      </p>
    </div>
  );
}

/** Unavailable-version actions use one ghost button, which also retries failed commands. */
export function UnavailablePackageIntentActions({
  packageId,
  interactive,
}: Readonly<{
  packageId: string;
  interactive: boolean;
}>) {
  const t = useTranslations(packageInstallMessages);
  const { locale } = useLocale();
  const { command, selection } = useWorkshopPreviewPackage(packageId);
  const pending = command.state.status === 'pending';
  const removing = selection.intent?.operation === 'remove';
  const retrying = command.state.status === 'failed'
    && command.state.lastIntent !== null;
  return (
    <div
      className="c-pub-release-actions"
      role="group"
      aria-label={t("installation_plan_for_this_extension")}
      aria-busy={pending}
    >
      {selection.actual ? (
        <button
          className="c-button c-button--ghost c-action-button"
          aria-busy={pending}
          title={pending ? t("updating_installation_plan") : undefined}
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
          <span>{retrying ? t("retry") : (removing ? t("undo_uninstall") : t("uninstall"))}</span>
        </button>
      ) : null}
      <p className="c-pub-action-status" role="status">
        {installStatusText(
          describePackageInstallState(selection, locale),
          selection,
          command.state.status,
          locale,
        )}
      </p>
    </div>
  );
}
