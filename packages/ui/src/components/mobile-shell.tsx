'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import {
  ArrowUpToLine,
  Check,
  ChevronRight,
  Ellipsis,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import { createPortal } from 'react-dom';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CompositionEvent,
  type ChangeEvent,
  type ReactNode,
  type Ref,
} from 'react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from '@daoyuan/ui/badge';
import { DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSubTrigger } from '@daoyuan/ui/dropdown-menu';
import { useThemeMode } from '@daoyuan/ui/theme';

/* Public contracts */

export type MobileShellTab = {
  key: string;
  label: string;
  /** Accessible name when the compact visible label is intentionally terse. */
  ariaLabel?: string;
  icon: LucideIcon;
  href: string;
  active?: boolean;
  /** Render as a plain anchor (full navigation) instead of the injected link component. */
  external?: boolean;
  /** A separate, emphasized destination beside the section tabs. */
  standalone?: boolean;
  target?: string;
  rel?: string;
  hidden?: boolean;
};

export type MobileShellSearchRegistration = {
  /** Optional scope control sharing the input's visual surface. */
  prefix?: ReactNode;
  /** Accessible label of the search input, e.g. "Search characters". */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Called before the user enters a query so consumers can prepare deferred data. */
  onIntent?: () => void;
  placeholder?: string;
  /** Optional reset behavior; defaults to clearing only the search value. */
  onReset?: () => void;
  resetLabel?: string;
};

/**
 * Collapsible menu items in an iOS-style local popover.
 * - label: group caption
 * - separator: horizontal divider between groups
 * - action: button row that closes on selection; trailing may contain a checkmark or count
 * - toggle: switch row that keeps the menu open
 * - submenu: nested menu for mutually exclusive choices such as versions
 * - custom: content such as segmented controls that does not fit a row
 */
export type MobileShellSubmenuItem = {
  key: string;
  label: ReactNode;
  ariaLabel?: string;
  icon?: LucideIcon;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type MobileShellMenuItem =
  | { kind: 'label'; key: string; label: ReactNode }
  | { kind: 'separator'; key: string }
  | {
      kind: 'action';
      key: string;
      label: ReactNode;
      ariaLabel?: string;
      icon?: LucideIcon;
      trailing?: ReactNode;
      disabled?: boolean;
      onSelect?: () => void;
    }
  | {
      kind: 'toggle';
      key: string;
      label: ReactNode;
      icon?: LucideIcon;
      checked: boolean;
      disabled?: boolean;
      onCheckedChange: (checked: boolean) => void;
    }
  | {
      kind: 'submenu';
      key: string;
      label: ReactNode;
      ariaLabel?: string;
      icon?: LucideIcon;
      trailing?: ReactNode;
      items: readonly MobileShellSubmenuItem[];
    }
  | { kind: 'custom'; key: string; content: ReactNode };

export type MobileShellMenuRegistration = {
  /** Accessible name of the menu, e.g. "Character sorting, filters and settings". */
  label: string;
  badgeCount?: number;
  items: readonly MobileShellMenuItem[];
};

/** The shared "Light mode" menu row. Every shell registers the same toggle through this hook so Wiki and Workshop mobile menus stay consistent. */
export function useMobileShellThemeMenuItem(): MobileShellMenuItem {
  const t = useTranslations(uiMessages);
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode();

  return useMemo<MobileShellMenuItem>(() => ({
    kind: 'toggle',
    key: 'theme',
    label: t('lightMode'),
    icon: Sun,
    checked: themeMode === 'light',
    onCheckedChange: (checked) => setThemeMode(checked ? 'light' : 'dark'),
  }), [setThemeMode, themeMode, t]);
}

export type MobileShellChromeRegistration = {
  title?: ReactNode;
  /** Page-specific actions rendered before search and menu controls. */
  leadingActions?: ReactNode;
  search?: MobileShellSearchRegistration;
  menu?: MobileShellMenuRegistration;
};

export type MobileShellLinkComponentProps = {
  href: string;
  className?: string;
  children?: ReactNode;
  'aria-label'?: string;
  'aria-current'?: 'page' | undefined;
};

export type MobileShellLinkComponent = ComponentType<MobileShellLinkComponentProps>;

/* Context: separate state and dispatch so registrations do not rerender on state changes. */

type RegisteredMobileShellChrome = MobileShellChromeRegistration & { id: number };

type MobileShellStateValue = {
  chrome: RegisteredMobileShellChrome | undefined;
  searchOpen: boolean;
  menuOpen: boolean;
};

type MobileShellDispatchValue = {
  registerChrome: (id: number, chrome: MobileShellChromeRegistration) => void;
  restoreMenuTriggerFocus: () => void;
  unregisterChrome: (id: number) => void;
  setSearchOpen: (open: boolean) => void;
  setMenuOpen: (open: boolean) => void;
};

const MobileShellStateContext = createContext<MobileShellStateValue | undefined>(undefined);
const MobileShellDispatchContext = createContext<MobileShellDispatchValue | undefined>(undefined);
const MobileShellTopBarActionsContext = createContext<HTMLDivElement | null>(null);

function useMobileShellState(): MobileShellStateValue | undefined {
  return useContext(MobileShellStateContext);
}

function useMobileShellDispatch(): MobileShellDispatchValue | undefined {
  return useContext(MobileShellDispatchContext);
}

/* MobileShell: provider, topbar, content and bottom navigation */

export type MobileShellProps = {
  tabs: readonly MobileShellTab[];
  /** Shared product brand rendered before every fallback or page-registered title. */
  brand?: ReactNode;
  /** Compact brand mark shown when the scroll-to-top action enters the top bar. */
  brandMarkSrc?: string;
  /** Fallback top bar title; a page-level chrome registration may override it. */
  title: ReactNode;
  /** Show the shared top-bar action only after the window has left the page top. */
  scrollToTop?: boolean;
  /** Items appended below a separator in the collapse menu, e.g. Settings. */
  menuFooterItems?: readonly MobileShellMenuItem[];
  /** Badge on the collapse-menu trigger when the page registered no badge of its own. */
  menuBadgeCount?: number;
  linkComponent: MobileShellLinkComponent;
  /** Hide top bar and tab bar (e.g. embed or focused-editor routes). */
  hideChrome?: boolean;
  navigationLabel?: string;
  /** Receives the persistent menu trigger for focus restoration after nested overlays close. */
  menuTriggerRef?: Ref<HTMLButtonElement>;
  children?: ReactNode;
};

export function MobileShell({
  tabs,
  brand,
  brandMarkSrc,
  title,
  scrollToTop = false,
  menuFooterItems = [],
  menuBadgeCount,
  linkComponent,
  hideChrome = false,
  navigationLabel,
  menuTriggerRef,
  children,
}: MobileShellProps) {
  const t = useTranslations(uiMessages);
  const [chrome, setChrome] = useState<RegisteredMobileShellChrome | undefined>(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [topBarActionsTarget, setTopBarActionsTarget] = useState<HTMLDivElement | null>(null);
  const menuTriggerNodeRef = useRef<HTMLButtonElement | null>(null);

  const registerChrome = useCallback((id: number, next: MobileShellChromeRegistration) => {
    setChrome({ id, ...next });
  }, []);
  const unregisterChrome = useCallback((id: number) => {
    setChrome((current) => (current?.id === id ? undefined : current));
  }, []);
  const restoreMenuTriggerFocus = useCallback(() => {
    if (!menuTriggerNodeRef.current?.isConnected) return;
    menuTriggerNodeRef.current.focus({ preventScroll: true });
  }, []);
  const setMenuTriggerNode = useCallback((node: HTMLButtonElement | null) => {
    menuTriggerNodeRef.current = node;
    if (typeof menuTriggerRef === 'function') {
      menuTriggerRef(node);
    } else if (menuTriggerRef) {
      menuTriggerRef.current = node;
    }
  }, [menuTriggerRef]);

  const hasMenu = Boolean(chrome?.menu) || menuFooterItems.length > 0;

  useEffect(() => {
    if (!chrome?.search) setSearchOpen(false);
  }, [chrome?.search]);
  useEffect(() => {
    if (!hasMenu) setMenuOpen(false);
  }, [hasMenu]);
  useEffect(() => {
    if (hideChrome) {
      setSearchOpen(false);
      setMenuOpen(false);
    }
  }, [hideChrome]);

  const stateValue = useMemo<MobileShellStateValue>(
    () => ({ chrome, searchOpen, menuOpen }),
    [chrome, searchOpen, menuOpen],
  );
  const dispatchValue = useMemo<MobileShellDispatchValue>(
    () => ({
      registerChrome,
      restoreMenuTriggerFocus,
      unregisterChrome,
      setSearchOpen,
      setMenuOpen,
    }),
    [registerChrome, restoreMenuTriggerFocus, unregisterChrome],
  );

  return (
    <MobileShellDispatchContext.Provider value={dispatchValue}>
      <MobileShellStateContext.Provider value={stateValue}>
        <MobileShellTopBarActionsContext.Provider value={topBarActionsTarget}>
          {hideChrome ? null : (
            <MobileTopBar
              brand={brand}
              brandMarkSrc={brandMarkSrc}
              title={title}
              scrollToTop={scrollToTop}
              menuFooterItems={menuFooterItems}
              menuBadgeCount={menuBadgeCount}
              menuLabel={t('openSettings')}
              menuTriggerRef={setMenuTriggerNode}
              menuTitle={t('settings')}
              cancelLabel={t('cancel')}
              topBarActionsRef={setTopBarActionsTarget}
            />
          )}
          {children}
          {hideChrome ? null : (
            <MobileTabBar
              tabs={tabs}
              linkComponent={linkComponent}
              navigationLabel={navigationLabel ?? t('tabNavigation')}
            />
          )}
        </MobileShellTopBarActionsContext.Provider>
      </MobileShellStateContext.Provider>
    </MobileShellDispatchContext.Provider>
  );
}

/* MobileShellChrome: page chrome registration; renders null and unregisters on unmount. */

let nextChromeRegistrationId = 0;

export function MobileShellChrome({
  title,
  leadingActions,
  search,
  menu,
}: MobileShellChromeRegistration) {
  const dispatch = useMobileShellDispatch();
  const idRef = useRef(0);
  if (idRef.current === 0) {
    nextChromeRegistrationId += 1;
    idRef.current = nextChromeRegistrationId;
  }

  const registerChrome = dispatch?.registerChrome;
  useEffect(() => {
    if (!registerChrome) return;
    registerChrome(idRef.current, { title, leadingActions, search, menu });
  }, [leadingActions, menu, registerChrome, search, title]);

  const unregisterChrome = dispatch?.unregisterChrome;
  useEffect(() => {
    if (!unregisterChrome) return;
    const id = idRef.current;
    return () => unregisterChrome(id);
  }, [unregisterChrome]);

  return null;
}

/**
 * Renders shell-level actions into the leading edge of the mobile top bar
 * without competing with page-owned title, search, or menu registrations.
 */
export function MobileShellTopBarActions({ children }: { children?: ReactNode }) {
  const target = useContext(MobileShellTopBarActionsContext);
  return target && children ? createPortal(children, target) : null;
}

function MobileShellTitle({
  brand,
  brandMarkSrc,
  children,
  collapsed = false,
}: {
  brand: ReactNode;
  brandMarkSrc?: string;
  children: ReactNode;
  collapsed?: boolean;
}) {
  const contextRef = useRef<HTMLSpanElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const pageRef = useRef<HTMLSpanElement>(null);
  const previousCollapsed = useRef(collapsed);
  const motion = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    if (previousCollapsed.current === collapsed) return;
    previousCollapsed.current = collapsed;
    const page = pageRef.current;
    const context = contextRef.current;
    if (!page || !context || typeof page.animate !== 'function') return;
    const style = getComputedStyle(page);
    const currentTransform = style.transform;
    const currentOffset = currentTransform === 'none' ? 0 : new DOMMatrixReadOnly(currentTransform).m41;
    const mark = markRef.current;
    const markWidth = mark ? mark.offsetWidth + parseFloat(getComputedStyle(mark).marginInlineEnd) : 0;
    const distance = context.offsetWidth - markWidth;
    motion.current?.cancel();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Commit the two layouts once, then move only the title's composited layer.
    motion.current = page.animate([
      { transform: `translateX(${currentOffset + (collapsed ? distance : -distance)}px)` },
      { transform: 'translateX(0)' },
    ], { duration: 360, easing: style.getPropertyValue('--ease-standard').trim() });
  }, [collapsed]);

  useEffect(() => () => motion.current?.cancel(), []);

  return (
    <span
      className="c-mobile-shell-title"
      data-brand-collapsed={collapsed ? 'true' : undefined}
    >
      {brandMarkSrc ? (
        <span ref={markRef} className="c-mobile-shell-title__mark" aria-hidden="true">
          <img src={brandMarkSrc} alt="" width="96" height="96" />
        </span>
      ) : null}
      <span ref={contextRef} className="c-mobile-shell-title__context">
        <span className="c-mobile-shell-title__brand">{brand}</span>
        <span className="c-mobile-shell-title__divider" aria-hidden="true" />
      </span>
      <span ref={pageRef} className="c-mobile-shell-title__page">{children}</span>
    </span>
  );
}

/* Topbar */

type MobileTopBarProps = {
  brand?: ReactNode;
  brandMarkSrc?: string;
  title: ReactNode;
  scrollToTop: boolean;
  menuFooterItems: readonly MobileShellMenuItem[];
  menuBadgeCount?: number;
  menuLabel: string;
  menuTriggerRef?: Ref<HTMLButtonElement>;
  menuTitle: string;
  cancelLabel: string;
  topBarActionsRef: (node: HTMLDivElement | null) => void;
};

function MobileTopBar({
  brand,
  brandMarkSrc,
  title,
  scrollToTop,
  menuFooterItems,
  menuBadgeCount,
  menuLabel,
  menuTriggerRef,
  menuTitle,
  cancelLabel,
  topBarActionsRef,
}: MobileTopBarProps) {
  const state = useMobileShellState();
  const dispatch = useMobileShellDispatch();

  const chrome = state?.chrome;
  const search = chrome?.search;
  const menu = chrome?.menu;
  const searchOpen = state?.searchOpen ?? false;
  const menuOpen = state?.menuOpen ?? false;
  const showMenuButton = Boolean(menu) || menuFooterItems.length > 0;
  const resolvedTitle = chrome?.title ?? title;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreSearchFocusRef = useRef(false);
  const scrollTopVisible = useScrollTopVisibility(scrollToTop);
  const showScrollTopAction = scrollToTop && !searchOpen && scrollTopVisible;

  function closeSearch(): void {
    restoreSearchFocusRef.current = true;
    dispatch?.setSearchOpen(false);
  }

  useEffect(() => {
    if (searchOpen || !restoreSearchFocusRef.current) return;
    restoreSearchFocusRef.current = false;
    searchTriggerRef.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  return (
    <header className="c-mobile-topbar c-app-entrance__topbar c-app-entrance__cascade">
      {searchOpen && search ? (
        <MobileSearchField
          ref={searchInputRef}
          search={search}
          onCancel={closeSearch}
        />
      ) : (
        <div className="c-mobile-topbar__heading">
          <h1 className="c-mobile-topbar__title">
            {brand ? (
              <MobileShellTitle
                brand={brand}
                brandMarkSrc={brandMarkSrc}
                collapsed={showScrollTopAction}
              >
                {resolvedTitle}
              </MobileShellTitle>
            ) : resolvedTitle}
          </h1>
        </div>
      )}
      <div className="c-mobile-topbar__actions">
        {showScrollTopAction ? <ScrollTopAction /> : null}
        <div
          className="c-mobile-topbar__leading-actions"
          ref={topBarActionsRef}
        />
        {chrome?.leadingActions}
        {search ? (
          <div className="c-mobile-topbar__search-action-slot">
            {searchOpen ? (
              <button
                type="button"
                className="c-mobile-topbar__search-cancel"
                onClick={closeSearch}
              >
                {cancelLabel}
              </button>
            ) : (
              <button
                ref={searchTriggerRef}
                type="button"
                className="c-mobile-topbar__action"
                aria-label={search.label}
                onClick={() => {
                  search.onIntent?.();
                  dispatch?.setSearchOpen(true);
                }}
              >
                <span className="c-mobile-topbar__action-visual" aria-hidden="true"><Search /></span>
              </button>
            )}
          </div>
        ) : null}
        {showMenuButton ? (
          <MobileMenu
            open={menuOpen}
            onOpenChange={(open) => dispatch?.setMenuOpen(open)}
            label={menu?.label ?? menuTitle}
            triggerLabel={menuLabel}
            badgeCount={menu?.badgeCount ?? menuBadgeCount}
            items={menu?.items ?? []}
            footerItems={menuFooterItems}
            triggerRef={menuTriggerRef}
          />
        ) : null}
      </div>
    </header>
  );
}

function MobileSearchField({
  ref,
  search,
  onCancel,
}: {
  ref: Ref<HTMLInputElement>;
  search: MobileShellSearchRegistration;
  onCancel: () => void;
}) {
  const t = useTranslations(uiMessages);
  const [draftValue, setDraftValue] = useState(search.value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);
  const lastCommittedValueRef = useRef(search.value);

  useEffect(() => {
    lastCommittedValueRef.current = search.value;
    if (!isComposingRef.current) setDraftValue(search.value);
  }, [search.value]);

  const setInputRef = useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (typeof ref === 'function') {
      ref(node);
    } else if (ref) {
      ref.current = node;
    }
  }, [ref]);

  function commitValue(value: string): void {
    if (lastCommittedValueRef.current === value) return;
    lastCommittedValueRef.current = value;
    search.onValueChange(value);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const value = event.currentTarget.value;
    const nativeIsComposing = 'isComposing' in event.nativeEvent
      && event.nativeEvent.isComposing === true;
    setDraftValue(value);
    if (!isComposingRef.current && !nativeIsComposing) {
      commitValue(value);
    }
  }

  function handleCompositionStart(): void {
    isComposingRef.current = true;
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLInputElement>): void {
    isComposingRef.current = false;
    const value = event.currentTarget.value;
    setDraftValue(value);
    commitValue(value);
  }

  function resetSearch(): void {
    isComposingRef.current = false;
    lastCommittedValueRef.current = '';
    setDraftValue('');
    if (search.onReset) search.onReset();
    else search.onValueChange('');
    inputRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="c-mobile-topbar__search" role="search">
      <div className="c-mobile-topbar__search-field">
        {search.prefix ?? <Search aria-hidden="true" className="c-mobile-topbar__search-icon" />}
        <input
          ref={setInputRef}
          autoFocus
          className="c-mobile-topbar__search-input"
          type="search"
          aria-label={search.label}
          placeholder={search.placeholder}
          value={draftValue}
          onFocus={search.onIntent}
          onChange={handleChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            // Also stops the native search-field clear, which would discard committed text.
            event.preventDefault();
            // During IME composition Escape belongs to the IME, which dismisses the candidate.
            if (isComposingRef.current || event.nativeEvent.isComposing) return;
            onCancel();
          }}
        />
        {draftValue.trim() ? (
          <button
            type="button"
            className="c-mobile-topbar__search-reset"
            aria-label={search.resetLabel ?? t('clearSearch')}
            title={search.resetLabel ?? t('clearSearch')}
            onClick={resetSearch}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* Collapsible menu: iOS-style local popover anchored to the topbar menu button */

type MobileMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name of the menu. */
  label: string;
  /** Accessible name of the trigger button. */
  triggerLabel: string;
  badgeCount?: number;
  items: readonly MobileShellMenuItem[];
  footerItems: readonly MobileShellMenuItem[];
  triggerRef?: Ref<HTMLButtonElement>;
};

function MobileMenu({
  open,
  onOpenChange,
  label,
  triggerLabel,
  badgeCount,
  items,
  footerItems,
  triggerRef,
}: MobileMenuProps) {
  return (
    <DropdownMenuPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          className="c-mobile-topbar__action"
          aria-label={triggerLabel}
        >
          <span className="c-mobile-topbar__action-visual" aria-hidden="true"><Ellipsis /></span>
          {badgeCount ? (
            <Badge variant="secondary" className="c-mobile-topbar__action-badge">
              {badgeCount > 99 ? '99+' : badgeCount}
            </Badge>
          ) : null}
        </button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          loop
          align="end"
          side="bottom"
          sideOffset={6}
          collisionPadding={12}
          className="c-mobile-menu"
          aria-label={label}
        >
          {items.map(renderMobileMenuItem)}
          {items.length > 0 && footerItems.length > 0 ? (
            <DropdownMenuPrimitive.Separator className="c-mobile-menu__separator" />
          ) : null}
          {footerItems.map(renderMobileMenuItem)}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

export type MobileShellFilterMenuActionsProps = {
  activeFilterCount?: number;
  ariaLabel?: string;
  onOpenFilters: (restoreMenuTriggerFocus: () => void) => void;
  onResetFilters: () => void;
  resetDisabled?: boolean;
  resetLabel?: string;
};

/**
 * Gallery-style menu row shared by mobile catalog surfaces: the primary filter
 * entry fills the row while reset remains a compact, independent icon action.
 */
export function MobileShellFilterMenuActions({
  activeFilterCount = 0,
  ariaLabel,
  onOpenFilters,
  onResetFilters,
  resetDisabled = false,
  resetLabel,
}: MobileShellFilterMenuActionsProps) {
  const t = useTranslations(uiMessages);
  const dispatch = useMobileShellDispatch();

  function openFilters(): void {
    const restoreMenuTriggerFocus = dispatch?.restoreMenuTriggerFocus ?? (() => undefined);
    dispatch?.setMenuOpen(false);
    // Let Radix release the menu's modal layer before the filter overlay acquires it.
    window.requestAnimationFrame(() => {
      onOpenFilters(restoreMenuTriggerFocus);
    });
  }

  function resetFilters(): void {
    dispatch?.setMenuOpen(false);
    onResetFilters();
  }

  // Both controls join the menu's roving collection so arrows, Home/End and typeahead reach them.
  return (
    <DropdownMenuPrimitive.Group
      className="c-mobile-menu__filter-actions"
      aria-label={ariaLabel ?? t('filterActions')}
    >
      <DropdownMenuItem asChild textValue={t('filters')} onSelect={openFilters}>
        <button
          type="button"
          className="c-mobile-menu__item c-mobile-menu__filter-trigger"
        >
          <SlidersHorizontal aria-hidden="true" className="c-mobile-menu__item-icon" />
          <span className="c-mobile-menu__item-label">{t('filters')}</span>
          {activeFilterCount > 0 ? (
            <Badge variant="secondary" aria-hidden="true">{activeFilterCount}</Badge>
          ) : null}
        </button>
      </DropdownMenuItem>
      <DropdownMenuPrimitive.Item
        asChild
        disabled={resetDisabled}
        textValue={resetLabel ?? t('resetFilters')}
        onSelect={resetFilters}
      >
        <button
          type="button"
          className="c-mobile-menu__filter-reset"
          aria-label={resetLabel ?? t('resetFilters')}
          title={resetLabel ?? t('resetFilters')}
          disabled={resetDisabled}
        >
          <RotateCcw aria-hidden="true" />
        </button>
      </DropdownMenuPrimitive.Item>
    </DropdownMenuPrimitive.Group>
  );
}

function renderMobileMenuItem(item: MobileShellMenuItem): ReactNode {
  const Icon = 'icon' in item ? item.icon : undefined;

  switch (item.kind) {
    case 'label':
      return (
        <DropdownMenuPrimitive.Label key={item.key} className="c-mobile-menu__label">
          {item.label}
        </DropdownMenuPrimitive.Label>
      );
    case 'separator':
      return (
        <DropdownMenuPrimitive.Separator key={item.key} className="c-mobile-menu__separator" />
      );
    case 'custom':
      return (
        <div key={item.key} className="c-mobile-menu__custom">
          {item.content}
        </div>
      );
    case 'toggle':
      return (
        <DropdownMenuCheckboxItem
          key={item.key}
          className="c-mobile-menu__item"
          checked={item.checked}
          disabled={item.disabled}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={item.onCheckedChange}
        >
          {Icon ? <Icon aria-hidden="true" className="c-mobile-menu__item-icon" /> : null}
          <span className="c-mobile-menu__item-label">{item.label}</span>
          <span className="c-mobile-menu__switch" aria-hidden="true" />
        </DropdownMenuCheckboxItem>
      );
    case 'submenu':
      return (
        <DropdownMenuPrimitive.Sub key={item.key}>
          <DropdownMenuSubTrigger
            className="c-mobile-menu__item c-mobile-menu__sub-trigger"
            aria-label={item.ariaLabel}
          >
            {Icon ? <Icon aria-hidden="true" className="c-mobile-menu__item-icon" /> : null}
            <span className="c-mobile-menu__item-label">{item.label}</span>
            {item.trailing ? (
              <span className="c-mobile-menu__trailing">{item.trailing}</span>
            ) : null}
            <ChevronRight aria-hidden="true" className="c-mobile-menu__sub-chevron" />
          </DropdownMenuSubTrigger>
          <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.SubContent
              loop
              sideOffset={8}
              alignOffset={-5}
              collisionPadding={12}
              className="c-mobile-menu c-mobile-menu--sub"
            >
              {item.items.map((choice) => {
                const ChoiceIcon = choice.icon;
                return (
                  <DropdownMenuItem
                    key={choice.key}
                    className="c-mobile-menu__item"
                    aria-label={choice.ariaLabel}
                    disabled={choice.disabled}
                    onSelect={choice.onSelect}
                  >
                    {ChoiceIcon ? (
                      <ChoiceIcon aria-hidden="true" className="c-mobile-menu__item-icon" />
                    ) : null}
                    <span className="c-mobile-menu__item-label">{choice.label}</span>
                    {choice.checked ? (
                      <Check aria-hidden="true" className="c-mobile-menu__choice-mark" />
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuPrimitive.SubContent>
          </DropdownMenuPrimitive.Portal>
        </DropdownMenuPrimitive.Sub>
      );
    case 'action':
      return (
        <DropdownMenuItem
          key={item.key}
          className="c-mobile-menu__item"
          aria-label={item.ariaLabel}
          disabled={item.disabled}
          onSelect={() => item.onSelect?.()}
        >
          {Icon ? <Icon aria-hidden="true" className="c-mobile-menu__item-icon" /> : null}
          <span className="c-mobile-menu__item-label">{item.label}</span>
          {item.trailing ? (
            <span className="c-mobile-menu__trailing">{item.trailing}</span>
          ) : null}
        </DropdownMenuItem>
      );
  }
}

/* Bottom segmented navigation (iOS Segmented Control) */

type MobileTabBarProps = {
  tabs: readonly MobileShellTab[];
  linkComponent: MobileShellLinkComponent;
  navigationLabel: string;
};

function MobileTabBar({ tabs, linkComponent: Link, navigationLabel }: MobileTabBarProps) {
  const visibleTabs = tabs.filter((tab) => !tab.hidden);

  const renderTab = (tab: MobileShellTab) => {
    const Icon = tab.icon;
    const className = tab.standalone
      ? 'c-mobile-tabbar__item c-mobile-tabbar__item--destination'
      : 'c-mobile-tabbar__item';
    const content = (
      <>
        <Icon aria-hidden="true" className="c-mobile-tabbar__item-icon" />
        <span className="c-mobile-tabbar__item-label">{tab.label}</span>
      </>
    );

    if (tab.external) {
      return (
        <a
          key={tab.key}
          className={className}
          href={tab.href}
          aria-label={tab.ariaLabel ?? tab.label}
          aria-current={tab.active ? 'page' : undefined}
          target={tab.target}
          rel={tab.rel}
        >
          {content}
        </a>
      );
    }

    return (
      <Link
        key={tab.key}
        href={tab.href}
        className={className}
        aria-label={tab.ariaLabel ?? tab.label}
        aria-current={tab.active ? 'page' : undefined}
      >
        {content}
      </Link>
    );
  };

  return (
    <div className="c-mobile-navigation c-app-entrance__navigation">
      <nav className="c-mobile-tabbar c-app-entrance__cascade" aria-label={navigationLabel}>
        {visibleTabs.filter((tab) => !tab.standalone).map(renderTab)}
      </nav>
      {visibleTabs.filter((tab) => tab.standalone).map(renderTab)}
    </div>
  );
}

const SCROLL_TOP_VISIBILITY_THRESHOLD = 24;

/**
 * Tracks whether the document has left the page top and batches scroll reads to
 * one animation frame. Consumers can coordinate related chrome from one state.
 */
function useScrollTopVisibility(enabled: boolean): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      return;
    }

    let frame = 0;

    const updateVisibility = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setVisible(window.scrollY > SCROLL_TOP_VISIBILITY_THRESHOLD);
      });
    };

    window.addEventListener('scroll', updateVisibility, { passive: true });
    updateVisibility();

    return () => {
      window.removeEventListener('scroll', updateVisibility);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return visible;
}

function ScrollTopAction() {
  const t = useTranslations(uiMessages);
  const handleClick = useCallback(() => {
    window.scrollTo({
      top: 0,
      behavior: typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  }, []);

  return (
    <button
      type="button"
      className="c-mobile-topbar__action c-mobile-topbar__scroll-top"
      aria-label={t('backToTop')}
      title={t('backToTop')}
      onClick={handleClick}
    >
      <ArrowUpToLine aria-hidden="true" />
    </button>
  );
}
