'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { packageInstallMessages } from './package-install-messages';

// Local Preview owns the behavior; Registry pages receive these through slots.

import { ArrowUpCircle, Check, CircleCheck, Clock3, CircleAlert, MoreHorizontal, Pin, PinOff, Share2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import {
  useWorkshopPreviewPackage,
} from './WorkshopPreviewSession';
import { availablePackageUpdateVersion } from '@daoyuan/previewer/view-model/package-update';
import { useToast } from '@daoyuan/ui/toast';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Notice } from '@daoyuan/ui/notice';
import { CopyErrorButton } from '@daoyuan/workshop-client/shell/CopyErrorButton';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';

import {
  describePackageInstallState,
  installStatusText,
  packageInstallIntentNeedsSupportedCard,
  presentDirectoryPackageInstall,
  presentReleasePackageInstall,
  primaryWithRetry,
  retryAlternates,
  type PackageInstallActionIcon,
} from './package-install-model';

/** The package facts installation controls need, independent of any directory view model. */
export type PackageIntentItem = Readonly<{
  packageId: string;
  latestRelease: Readonly<{ version: string; displayName: string }>;
  recentAvailableVersions: readonly string[];
}>;

type PackageIntentRegistryStatusProps = Readonly<{
  failurePresentation: Readonly<{ title: string; description: string }>;
  failureId?: string | null;
  interactive: boolean;
  onRetry(): void;
  status: 'loading' | 'ready' | 'failed' | 'not-found';
}>;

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
      {Glyph === null ? null : <Glyph aria-hidden />}
      {pending ? <LoadingIcon className="c-action-button__pending" /> : null}
    </>
  );
}

const REGISTRY_STATUS_TOAST_ID = 'workshop-registry-status';
const REGISTRY_FAILED_TOAST_ID = 'workshop-registry-failed';

export function PackageIntentRegistryStatus({
  failurePresentation,
  failureId,
  interactive,
  onRetry,
  status,
}: PackageIntentRegistryStatusProps) {
  const t = useTranslations(packageInstallMessages);
  const { showToast, closeToast } = useToast();
  const { title: failureTitle, description: failureDescription } = failurePresentation;
  const loading = status === 'loading';
  const failed = status === 'failed';
  const hidden = status === 'not-found' || (status === 'ready' && interactive);
  const stale = !loading && !failed && !hidden;
  const feedbackKey = failed ? `failed:${failureId ?? ''}` : loading ? 'loading' : stale ? 'stale' : null;
  const [dismissedFeedback, setDismissedFeedback] = useState<string | null>(null);
  if (dismissedFeedback !== null && dismissedFeedback !== feedbackKey) setDismissedFeedback(null);
  const active = dismissedFeedback !== feedbackKey;

  useEffect(() => {
    if ((loading || stale) && active) {
      showToast({
        id: REGISTRY_STATUS_TOAST_ID,
        message: loading ? t("loading_public_directory") : t("current_directory_expired"),
        description: loading
          ? t("you_can_browse_current_directory_content_installation_plans_can_be_che")
          : t("refresh_the_page_before_adjusting_the_installation_plan"),
        tone: loading ? 'info' : 'warning',
        duration: 6000,
        persistent: stale,
        onDismiss: () => setDismissedFeedback(feedbackKey),
      });
    } else {
      closeToast(REGISTRY_STATUS_TOAST_ID);
    }
  }, [loading, stale, active, feedbackKey, t, showToast, closeToast]);

  useEffect(() => {
    if (failed && active) {
      showToast({
        id: REGISTRY_FAILED_TOAST_ID,
        message: failureTitle,
        description: `${failureDescription} ${t("installation_adjustments_paused")}`,
        tone: 'error',
        persistent: true,
        onDismiss: () => setDismissedFeedback(feedbackKey),
        actions: <>
          <RefreshActionButton label={t("retry_public_directory")} size="icon-sm" onClick={onRetry} />
          <CopyErrorButton failure={{ failureId, code: 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' }} />
        </>,
      });
    } else {
      closeToast(REGISTRY_FAILED_TOAST_ID);
    }
  }, [failed, active, feedbackKey, failureTitle, failureDescription, failureId, t, onRetry, showToast, closeToast]);

  useEffect(() => () => {
    closeToast(REGISTRY_STATUS_TOAST_ID);
    closeToast(REGISTRY_FAILED_TOAST_ID);
  }, [closeToast]);

  return loading ? (
    <noscript>
      <Notice title={t("current_directory_content_can_be_browsed")}>
        {t("enable_javascript_to_check_and_adjust_installation_plans")}</Notice>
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
  item: PackageIntentItem;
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
  // The same rule that offers the card's Update action, so the pill and the button never disagree.
  const updatable = !failed && !selection.unsupportedCard && !planned && availablePackageUpdateVersion({
    actualVersion: selection.actualVersion,
    proposedVersion: selection.proposedVersion,
    latestAvailableVersion: item.latestRelease.version,
  }) !== null;
  const Icon = failed || selection.unsupportedCard ? CircleAlert
    : planned ? Clock3 : updatable ? ArrowUpCircle : CircleCheck;
  const shortText = failed ? t("action_failed") : selection.unsupportedCard ? t("unsupported")
    : !selection.actual ? t("pending_installation") : !selection.proposed ? t("pending_removal") : switching ? t("pending_switch")
      : updatable ? t("update_available") : t("installed");
  const state = failed || selection.unsupportedCard ? 'failed' : planned ? 'planned' : updatable ? 'update' : 'installed';
  return (
    <p className="c-pub-action-status" data-state={state} role="status" title={text} aria-label={text}>
      <Icon aria-hidden="true" className="c-pub-action-status__icon" />
      <span>{shortText}</span>
    </p>
  );
}

/**
 * Card utilities: feedback and share. Neither is available yet; they keep the row's full colour and stay focusable,
 * announcing that through aria-disabled and their hint instead of a native disabled state that would drop them from
 * the tab order and dim them.
 */
function CardUtilityButtons() {
  const t = useTranslations(packageInstallMessages);
  return <>
    <Button className="c-pub-card-placeholder" size="icon-sm" variant="ghost" type="button" aria-disabled="true" aria-label={t("feedback")} title={t("feedback_is_not_available_yet")}><CircleAlert aria-hidden="true" /></Button>
    <Button className="c-pub-card-placeholder" size="icon-sm" variant="ghost" type="button" aria-disabled="true" aria-label={t("share")} title={t("sharing_is_not_available_yet")}><Share2 aria-hidden="true" /></Button>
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
  item: PackageIntentItem;
  onPin(version: string): Promise<boolean>;
}>) {
  const t = useTranslations(packageInstallMessages);
  const [selectedVersion, setSelectedVersion] = useState('');
  return (
    <span className="c-pub-pin-select" data-pinned={pinned}
      title={pinned ? t("version_pinned_choose_another_version") : t("pin_version")}>
      <Pin aria-hidden="true" className="c-pub-pin-select__glyph" />
      <select
        className="c-pub-pin-select__control"
        aria-label={`${t("pin")} ${item.latestRelease.displayName} ${t("version_246")}`}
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
  );
}

/**
 * Directory actions: one primary control, the card utilities and the version pin. On the card an installed work
 * shows a quiet Installed mark and a planned install offers Cancel install in the primary slot; uninstalling stays
 * on the package page and in Local Preview, where the whole plan is in view.
 */
export function DirectoryPackageIntentAction({
  item,
  interactive,
  favorite = null,
}: Readonly<{
  item: PackageIntentItem;
  interactive: boolean;
  /** Favorites do not depend on Tavern, so the control stays usable when installation is not interactive. */
  favorite?: ReactNode;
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
    ...model.secondary.filter((action) => action.intent.operation !== 'remove'),
  ];
  // A planned install takes Cancel install as its primary control.
  const cancelInstall = !selection.actual && selection.proposed && primary?.intent == null
    ? secondaryActions.find((action) => action.intent.operation === 'clear')
    : undefined;
  const otherActions = secondaryActions.filter((action) => action !== cancelInstall);
  const installedMark = primary?.intent == null && selection.actual && selection.proposed;
  // A plain Install on a directory card waits for the card's hover or focus on desktop, as in production.
  const revealInstallOnHover = !selection.actual && !selection.proposed && !selection.hardPinned
    && primary?.intent?.operation === 'add-unlocked' && command.state.status === 'idle';
  const actionBarRef = useRef<HTMLDivElement>(null);
  const leadingRef = useRef<HTMLDivElement>(null);
  const fullUtilitiesRef = useRef<HTMLSpanElement>(null);
  const favoriteRef = useRef<HTMLSpanElement>(null);
  const menuFavoriteRef = useRef<HTMLSpanElement>(null);
  const pinRef = useRef<HTMLSpanElement>(null);
  const utilityToggleRef = useRef<HTMLButtonElement>(null);
  const utilityMenuRef = useRef<HTMLDivElement>(null);
  const [utilityLayout, setUtilityLayout] = useState<'full' | 'compact' | 'menu'>('full');
  const utilitiesCollapsed = utilityLayout !== 'full';
  const favoriteCollapsed = utilityLayout === 'menu';
  const [utilitiesOpen, setUtilitiesOpen] = useState(false);
  const hasFavorite = Boolean(favorite);
  const actionLayoutKey = [primary?.label, cancelInstall?.label, ...otherActions.map((action) => action.label)].join('|');

  useEffect(() => {
    const bar = actionBarRef.current;
    const leading = leadingRef.current;
    const full = fullUtilitiesRef.current;
    const star = favoriteRef.current;
    const trigger = utilityToggleRef.current;
    if (!bar || !leading || !full || !trigger || typeof ResizeObserver === 'undefined') return;
    const desktop = window.matchMedia('(width > 40rem)');
    // Shared border-box sizing gives layout widths for buttons and the pending
    // SVG alike, without including the card's entrance or reflow transform.
    // Collapsed utility contents keep their `max-content` computed width.
    const layoutWidth = (element: Element) => Number.parseFloat(getComputedStyle(element).width) || 0;
    const measure = () => {
      const availableWidth = layoutWidth(bar);
      if (availableWidth === 0) return;
      const actions = Array.from(leading.children);
      const leadingGap = Number.parseFloat(getComputedStyle(leading).columnGap) || 0;
      const barGap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
      const leadingWidth = actions.reduce((width, action) => width + layoutWidth(action), 0)
        + Math.max(0, actions.length - 1) * leadingGap;
      const fullWidth = layoutWidth(full);
      // Measure the contents, never the animated wrappers. The pin and ⋯ share a slot.
      const remaining = availableWidth - leadingWidth - barGap - layoutWidth(trigger);
      const starWidth = star ? layoutWidth(star) : 0;
      full.parentElement!.style.setProperty('--card-utility-items-width', `${fullWidth}px`);
      const layout = star && starWidth > remaining ? 'menu'
        : !desktop.matches || fullWidth + starWidth > remaining ? 'compact' : 'full';
      // Move focus before its control becomes inert or leaves the DOM.
      const active = document.activeElement;
      const hidingUtility = layout === 'full'
        ? active === trigger || utilityMenuRef.current?.contains(active)
        : full.contains(active) || pinRef.current?.contains(active);
      const hidingStar = layout === 'menu' ? star?.contains(active) : menuFavoriteRef.current?.contains(active);
      if (hidingUtility || hidingStar) {
        const target = layout !== 'full' && !trigger.disabled ? trigger
          : leading.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? bar;
        target.focus({ preventScroll: true });
      }
      setUtilityLayout(layout);
      if (layout === 'full') setUtilitiesOpen(false);
    };
    const observer = new ResizeObserver(measure);
    [bar, leading, full, trigger, ...Array.from(leading.children)].forEach((element) => observer.observe(element));
    if (star) observer.observe(star);
    desktop.addEventListener('change', measure);
    measure();
    return () => {
      observer.disconnect();
      desktop.removeEventListener('change', measure);
    };
  }, [actionLayoutKey, hasFavorite]);

  const pinSelect = (
    <PinVersionSelect
      candidateDisabled={candidateDisabled}
      pinned={selection.hardPinned}
      item={item}
      key={command.state.successToken}
      onPin={(version) => command.execute({ operation: 'pin', version })}
    />
  );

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
        {primary?.intent != null ? <Button
          className="c-action-button"
          size="sm"
          data-tone={primary.icon === 'update' ? 'update' : undefined}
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
        </Button> : null}
        {cancelInstall ? (
          <Button
            className="c-action-button"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => void command.execute(cancelInstall.intent)}
          >
            <span className="c-pub-split-action__label">{t("cancel_installation")}</span>
          </Button>
        ) : null}
        {installedMark && !pending ? (
          // The cover's status pill names the installation for assistive technology; this mark only repeats it.
          <span className="c-pub-card-installed" aria-hidden="true">
            <Check aria-hidden="true" />
            <span>{t("installed")}</span>
          </span>
        ) : null}
        {otherActions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant={action.tone}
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
          </Button>
        ))}
        </div>
        <span className="c-pub-card-utilities">
          {/* Inert while collapsed, so the hidden row leaves the tab order too. */}
          <span className="c-pub-card-foldable"
            data-collapsed={utilitiesCollapsed || undefined} aria-hidden={utilitiesCollapsed || undefined}
            inert={utilitiesCollapsed || undefined}>
            <span className="c-pub-card-placeholder-items" ref={fullUtilitiesRef}><CardUtilityButtons /></span>
          </span>
          {hasFavorite ? (
            <span className="c-pub-card-foldable c-pub-card-foldable--favorite"
              data-collapsed={favoriteCollapsed || undefined} aria-hidden={favoriteCollapsed || undefined}
              inert={favoriteCollapsed || undefined}>
              <span className="c-pub-card-favorite-slot" ref={favoriteRef}>{favorite}</span>
            </span>
          ) : null}
          <span className="c-pub-card-utility-slot">
            {!utilitiesCollapsed ? <span className="c-pub-card-pin" ref={pinRef}>{pinSelect}</span> : null}
            <Popover open={utilitiesCollapsed && utilitiesOpen} onOpenChange={setUtilitiesOpen}>
              <PopoverTrigger asChild>
                <Button className="c-pub-card-utility-toggle" size="icon-sm" variant="ghost" type="button"
                  ref={utilityToggleRef}
                  disabled={!utilitiesCollapsed}
                  aria-hidden={!utilitiesCollapsed || undefined}
                  aria-label={utilitiesOpen ? t("collapse_additional_card_actions") : t("expand_additional_card_actions")}>
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent side="left" align="center" sideOffset={4}
                ref={utilityMenuRef}
                inert={!utilitiesCollapsed || undefined}
                onCloseAutoFocus={(event) => {
                  if (!utilitiesCollapsed) event.preventDefault();
                }}
                className="c-pub-card-utility-menu" aria-label={t("additional_card_actions")}>
                <CardUtilityButtons />
                {favoriteCollapsed ? <span className="c-pub-card-favorite-slot" ref={menuFavoriteRef}>{favorite}</span> : null}
                <span className="c-pub-card-pin">{pinSelect}</span>
              </PopoverContent>
            </Popover>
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
          <Button
            className="c-action-button"
            size="lg"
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
          </Button>
        )}
        {model.secondary.map((action) => (
          <Button
            key={action.label}
            className="c-action-button"
            size="lg"
            variant={action.tone}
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
          </Button>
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
        <Button
          className="c-action-button"
          size="lg"
          variant="ghost"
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
        </Button>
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
