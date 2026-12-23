'use client';

import type { MessageParameters } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ArrowUpCircle, Boxes, CircleCheck, List, Star, type LucideIcon } from 'lucide-react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

import type { IsPackageUpdatable } from '@daoyuan/registry/action-slots';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';

import {
  favoritesBlockedMessage,
  useFavoritePackages,
  type FavoritePackagesStatus,
} from '../favorites/use-favorite-packages';

type MessageTranslator = (key: keyof typeof registryMessages.en, params?: MessageParameters) => string;

const DIRECTORY_SCOPES = ['all', 'installed', 'favorited'] as const;
const DIRECTORY_INSTALLED_SCOPES = ['all', 'updatable'] as const;
type DirectoryScope = (typeof DIRECTORY_SCOPES)[number];
type DirectoryInstalledScope = (typeof DIRECTORY_INSTALLED_SCOPES)[number];

/** Shallow replace keeps scope changes out of Back history while the URL carries them across page returns. */
const SCOPE_URL_OPTIONS = Object.freeze({ history: 'replace' as const, shallow: true });
const directoryScopeParser = parseAsStringLiteral(DIRECTORY_SCOPES)
  .withDefault('all').withOptions(SCOPE_URL_OPTIONS);
const directoryInstalledScopeParser = parseAsStringLiteral(DIRECTORY_INSTALLED_SCOPES)
  .withDefault('all').withOptions(SCOPE_URL_OPTIONS);

export interface DirectoryScopeControls {
  scope: DirectoryScope;
  onScopeChange(scope: DirectoryScope): void;
  installedScope?: DirectoryInstalledScope;
  onInstalledScopeChange?(scope: DirectoryInstalledScope): void;
  /** Installed works among the loaded ones with a newer release; the installed option marks them with a dot. */
  updatableCount?: number;
}

type ScopeItem = Readonly<{ packageId: string; latestRelease: { version: string } }>;

/**
 * Directory scope is a display filter over loaded items. It lives in the URL (`scope`, `installed`) so returning
 * from a package page restores it, but it never changes Registry queries. The favorited scope reads this
 * browser's favorites, which are empty until the client has read storage.
 */
export function useDirectoryScope<Item extends ScopeItem>(
  items: readonly Item[],
  installedPackageIds: ReadonlySet<string>,
  isPackageUpdatable: IsPackageUpdatable,
): {
  scope: DirectoryScope;
  installedScope: DirectoryInstalledScope;
  onScopeChange: (scope: DirectoryScope) => void;
  onInstalledScopeChange: (scope: DirectoryInstalledScope) => void;
  visibleItems: readonly Item[];
  updatableCount: number;
  favoritesStatus: FavoritePackagesStatus;
} {
  const [scope, setScopeState] = useQueryState('scope', directoryScopeParser);
  const [installedScope, setInstalledScopeState] = useQueryState('installed', directoryInstalledScopeParser);
  const setScope = useCallback((next: DirectoryScope) => { void setScopeState(next); }, [setScopeState]);
  const setInstalledScope = useCallback((next: DirectoryInstalledScope) => {
    void setInstalledScopeState(next);
  }, [setInstalledScopeState]);
  const { packageIds: favoritePackageIds, status: favoritesStatus } = useFavoritePackages();
  const updatableItems = useMemo(() => items.filter((item) => (
    installedPackageIds.has(item.packageId)
    && isPackageUpdatable(item.packageId, item.latestRelease.version) === true
  )), [installedPackageIds, isPackageUpdatable, items]);
  const visibleItems = useMemo(() => {
    if (scope === 'favorited') return items.filter((item) => favoritePackageIds.has(item.packageId));
    if (scope !== 'installed') return items;
    if (installedScope === 'updatable') return updatableItems;
    return items.filter((item) => installedPackageIds.has(item.packageId));
  }, [favoritePackageIds, installedPackageIds, installedScope, items, scope, updatableItems]);
  return {
    scope,
    installedScope,
    onScopeChange: setScope,
    onInstalledScopeChange: setInstalledScope,
    visibleItems,
    updatableCount: updatableItems.length,
    favoritesStatus,
  };
}

/**
 * Empty-state copy for the active scope, so every directory surface describes
 * the same scope identically. `null` while the default scope is active.
 */
export function directoryScopeEmptyState(
  scope: DirectoryScope,
  installedScope: DirectoryInstalledScope,
  t: MessageTranslator,
  /** Whether a query, type or theme narrows the scope; favorites then say so instead of "none yet". */
  filtersActive: boolean,
  /** Favorites this browser cannot read are not "none yet". */
  favoritesStatus: FavoritePackagesStatus,
): Readonly<{ title: string; description: string }> | null {
  if (scope === 'favorited') {
    const blocked = favoritesBlockedMessage(favoritesStatus);
    if (blocked !== null) return { title: t(blocked), description: t("favoritesStayInThisBrowser") };
    return {
      title: t(filtersActive ? "no_favorited_content_under_the_current_filters" : "no_favorited_content_yet"),
      description: t("select_the_star_on_a_work_to_keep_it_here"),
    };
  }
  if (scope !== 'installed') return null;
  return installedScope === 'updatable'
    ? { title: t("no_updates_available_under_the_current_filters"), description: t("content_appears_here_when_an_installed_extension_releases_a_new_versio") }
    : { title: t("no_installed_content_under_the_current_filters"), description: t("pending_content_appears_here_after_it_is_applied_to_the_character_card") };
}

const SCOPE_OPTIONS = [
  { value: 'all', label: "all_works", icon: Boxes },
  { value: 'installed', label: "installed", icon: CircleCheck },
  { value: 'favorited', label: "favorited", icon: Star },
] as const;

/**
 * Compact layouts use icons, retaining accessible labels. Keep them legible at 0.75rem and use a distinct glyph
 * for the nested All option.
 */
const INSTALLED_SCOPE_OPTIONS = [
  { value: 'all', label: "all", icon: List },
  { value: 'updatable', label: "update_available", icon: ArrowUpCircle },
] as const;

/**
 * One option of a scope radiogroup. Both groups carry the same ARIA contract,
 * so it lives here instead of at every call site; the caller decides which
 * option holds the group's tab stop. Compact layouts replace the label with
 * the icon and keep the accessible name.
 */
function ScopeOption({ label, accessibleLabel = label, icon: Icon, checked, tabbable, className, compact = false, fillWhenChecked = false, marked = false, onSelect, onKeyDown, optionRef }: Readonly<{
  label: string;
  /** The option's name when it says more than its visible label, such as how many updates wait. */
  accessibleLabel?: string;
  icon: LucideIcon;
  checked: boolean;
  tabbable: boolean;
  className: string;
  compact?: boolean;
  /** A glyph that fills while its option is chosen, as the favorites star does. */
  fillWhenChecked?: boolean;
  /** Draws the gold dot after the label. */
  marked?: boolean;
  onSelect?: () => void;
  onKeyDown?(event: ReactKeyboardEvent<HTMLButtonElement>): void;
  optionRef?(node: HTMLButtonElement | null): void;
}>) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={accessibleLabel}
      className={className}
      tabIndex={tabbable ? 0 : -1}
      ref={optionRef}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <Icon aria-hidden="true" fill={fillWhenChecked && checked ? 'currentColor' : 'none'} />
      {compact ? null : <span>{label}</span>}
      {marked && !compact ? <span className="c-directory-scope__dot" aria-hidden="true" /> : null}
    </button>
  );
}

/**
 * Directory scope has a primary row and nested installed scopes. CSS transitions control preview and indicator
 * movement. Use a manual radiogroup because nested buttons are invalid. The collapsed preview is a
 * noninteractive, hidden hit region; one INSTALLED_SCOPE_OPTIONS table and one selection operation drive all
 * layers.
 */
export function DirectoryScopeFilters({
  scope,
  onScopeChange,
  installedScope = 'all',
  onInstalledScopeChange,
  updatableCount = 0,
  compact = false,
}: DirectoryScopeControls & { compact?: boolean }) {
  const t = useTranslations(registryMessages);
  const [previewScope, setPreviewScope] = useState<DirectoryInstalledScope | null>(null);
  const scopeButtons = useRef(new Map<DirectoryScope, HTMLButtonElement>());
  const subScopeButtons = useRef(new Map<DirectoryInstalledScope, HTMLButtonElement>());

  // Activating the installed scope fades its level-1 label out; move a caret
  // that sat there into the active sub option so keyboard and touch users
  // never rest on an invisible control.
  useEffect(() => {
    if (scope !== 'installed') return;
    if (document.activeElement !== scopeButtons.current.get('installed')) return;
    subScopeButtons.current.get(installedScope)?.focus({ preventScroll: true });
  }, [installedScope, scope]);

  const selectInstalledScope = useCallback((next: DirectoryInstalledScope) => {
    setPreviewScope(null);
    if (scope !== 'installed') onScopeChange('installed');
    if (installedScope !== next) onInstalledScopeChange?.(next);
  }, [installedScope, onInstalledScopeChange, onScopeChange, scope]);

  /**
   * The expanded installed cell fades its level-1 radio out, so the caret goes
   * to the sub option that carries the same selection; while the cell is still
   * collapsed the level-1 radio is the visible one, and the effect above moves
   * the caret on once the cell expands.
   */
  const focusScopeOption = (value: DirectoryScope): void => {
    const expanded = value === 'installed' && scope === 'installed';
    const target = expanded
      ? subScopeButtons.current.get(installedScope)
      : scopeButtons.current.get(value);
    target?.focus({ preventScroll: true });
  };

  const moveScopeFocus = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: DirectoryScope,
  ): void => {
    const currentIndex = SCOPE_OPTIONS.findIndex((option) => option.value === current);
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      SCOPE_OPTIONS.length,
      'horizontal',
    );
    const next = nextIndex === null ? undefined : SCOPE_OPTIONS[nextIndex];
    if (!next) return;
    event.preventDefault();
    // Selection follows focus, so the scope moves to wherever the caret lands.
    if (scope !== next.value) onScopeChange(next.value);
    focusScopeOption(next.value);
  };

  const moveInstalledScopeFocus = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void => {
    // Arrowing past either end of the sub options leaves the installed cell
    // for its level-1 neighbor, so every scope stays reachable by keyboard.
    const neighbor = event.key === 'ArrowLeft' && currentIndex === 0 ? -1
      : event.key === 'ArrowRight' && currentIndex === INSTALLED_SCOPE_OPTIONS.length - 1 ? 1
        : 0;
    if (neighbor !== 0) {
      const installedIndex = SCOPE_OPTIONS.findIndex((option) => option.value === 'installed');
      const next = SCOPE_OPTIONS[installedIndex + neighbor];
      if (!next) return;
      event.preventDefault();
      onScopeChange(next.value);
      scopeButtons.current.get(next.value)?.focus({ preventScroll: true });
      return;
    }
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      INSTALLED_SCOPE_OPTIONS.length,
      'horizontal',
    );
    const next = nextIndex === null ? undefined : INSTALLED_SCOPE_OPTIONS[nextIndex];
    if (!next) return;
    event.preventDefault();
    selectInstalledScope(next.value);
    subScopeButtons.current.get(next.value)?.focus({ preventScroll: true });
  };

  return (
    <div
      className={`c-directory-scope c-app-entrance__segments${compact ? ' c-directory-scope--compact' : ''}`}
      role="radiogroup"
      aria-label={t("directory_scope")}
      data-scope={scope}
      style={{
        '--scope-control-count': SCOPE_OPTIONS.length,
        /* Leads the list controls; the sort capsule follows it on the shared entrance timeline. */
        '--app-entrance-segment-index': 0,
      } as CSSProperties}
    >
      {SCOPE_OPTIONS.map((option, optionIndex) => {
        const active = scope === option.value;
        const installed = option.value === 'installed';
        const updatesWaiting = installed && updatableCount > 0;
        // Roving tabindex, one stop per group: the level-1 group stops at the
        // checked option, except installed, whose radio fades out while its
        // sub options are expanded; then the first option keeps the stop and
        // the checked sub option carries the second.
        const tabbable = scope === 'installed' ? optionIndex === 0 : active;
        return (
          <div
            key={option.value}
            className={`c-directory-scope__cell${installed ? ' c-directory-scope__cell--installed' : ''}`}
            data-active={active}
          >
            <ScopeOption
              label={t(option.label)}
              accessibleLabel={updatesWaiting
                ? t("installed_with_updates_value", { value1: updatableCount })
                : undefined}
              marked={updatesWaiting && !active}
              icon={option.icon}
              checked={active}
              tabbable={tabbable}
              className="c-directory-scope__option"
              compact={compact}
              fillWhenChecked={option.value === 'favorited'}
              optionRef={(node) => {
                if (node) scopeButtons.current.set(option.value, node);
                else scopeButtons.current.delete(option.value);
              }}
              onSelect={() => { if (!active) onScopeChange(option.value); }}
              onKeyDown={(event) => moveScopeFocus(event, option.value)}
            />
            {installed ? (
              <>
                <p className="c-directory-scope__hint" aria-hidden="true">
                  {INSTALLED_SCOPE_OPTIONS.map((sub) => (
                    <span
                      key={sub.value}
                      data-preview={previewScope === sub.value ? 'true' : undefined}
                    >
                      {compact ? <sub.icon aria-hidden="true" /> : (
                        <>
                          <sub.icon aria-hidden="true" />
                          {t(sub.label)}
                        </>
                      )}
                    </span>
                  ))}
                </p>
                {active ? null : (
                  <div className="c-directory-scope__halves">
                    {INSTALLED_SCOPE_OPTIONS.map((sub) => (
                      <button
                        key={sub.value}
                        type="button"
                        aria-hidden="true"
                        tabIndex={-1}
                        className="c-directory-scope__half"
                        onClick={() => selectInstalledScope(sub.value)}
                        onMouseEnter={() => setPreviewScope(sub.value)}
                        onMouseLeave={() => setPreviewScope((current) => (
                          current === sub.value ? null : current
                        ))}
                      />
                    ))}
                  </div>
                )}
                <div
                  className="c-directory-scope__sub"
                  role="radiogroup"
                  aria-label={t("installed_scope")}
                  data-checked={installedScope}
                >
                  {INSTALLED_SCOPE_OPTIONS.map((sub, subIndex) => (
                    <ScopeOption
                      key={sub.value}
                      label={t(sub.label)}
                      icon={sub.icon}
                      checked={installedScope === sub.value}
                      tabbable={installedScope === sub.value}
                      className="c-directory-scope__sub-option"
                      compact={compact}
                      optionRef={(node) => {
                        if (node) subScopeButtons.current.set(sub.value, node);
                        else subScopeButtons.current.delete(sub.value);
                      }}
                      onSelect={() => selectInstalledScope(sub.value)}
                      onKeyDown={(event) => moveInstalledScopeFocus(event, subIndex)}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
