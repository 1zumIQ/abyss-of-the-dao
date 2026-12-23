'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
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
  X,
} from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive, Slot } from 'radix-ui';
import { createPortal } from 'react-dom';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentType,
  type CompositionEvent,
  type ChangeEvent,
  type ReactNode,
  type Ref,
} from 'react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSubTrigger } from '@daoyuan/ui/dropdown-menu';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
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
  /** The longest value the field accepts, in code points. */
  maximumCodePoints?: number;
  /** Optional reset behavior; defaults to clearing only the search value. */
  onReset?: () => void;
  resetLabel?: string;
  /**
   * Opened by the page, such as from its own search row: while true the field and Cancel replace the title, and
   * the bar draws no search button of its own. Cancel and Escape call onCancel.
   */
  expanded?: boolean;
  onCancel?: () => void;
  /** The field's end control: a reset arrow (the default) or a plain clear cross. */
  resetIcon?: 'reset' | 'clear';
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
      /**
       * Accent: a host session's way out, drawn gold on a soft gold row when it leads the menu.
       * Danger: a destructive command, such as unlisting a work, drawn in the error colour with its icon.
       */
      tone?: 'accent' | 'danger';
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
  /**
   * Names the ⋯ trigger from the badge it shows, e.g. "More, 3 unread notifications"; returning undefined keeps
   * the shell's own name.
   */
  triggerLabel?: (badgeCount: number | undefined) => string | undefined;
  items: readonly MobileShellMenuItem[];
  /**
   * Administration: the admin pages' menu, as their phone boards draw it: as tall as its rows, group labels set
   * as plain captions and quiet trailing text.
   */
  variant?: 'administration';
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
  search?: MobileShellSearchRegistration;
  menu?: MobileShellMenuRegistration;
};

export type MobileShellStatusTone = 'neutral' | 'accent' | 'warning' | 'danger';

/** One line of state under the top bar title, such as autosave or a host connection. */
export type MobileShellStatusRegistration = {
  label: ReactNode;
  /** A shorter label used while another status shares the line, so both fit the title column. */
  shortLabel?: ReactNode;
  tone?: MobileShellStatusTone;
  /** Lead the label with a dot in the tone's color. */
  indicator?: boolean;
  /** One inline command after the label, such as "Save now". */
  action?: {
    label: ReactNode;
    ariaLabel?: string;
    /** The command is running: it ignores presses but stays in place, so keyboard focus is not lost. */
    pending?: boolean;
    onSelect: () => void;
  };
};

/**
 * A host session that owns a way out of the app, such as the Tavern embed. Its control takes the leading slot
 * unless a page's back link holds it; then the same command becomes the first menu row.
 */
export type MobileShellSessionRegistration = {
  /** Leading-slot control; render a button with the `c-mobile-topbar__action` class. */
  control: ReactNode;
  /** The same command as a menu row, shown while a back link holds the leading slot. */
  menuItem: MobileShellMenuItem;
  /** Session state, shown after the page's own status. */
  status?: MobileShellStatusRegistration;
};

/** The page's one control in the floating layer's end slot, on the menu's axis, in place of Back to top. */
export type MobileShellFloatActionRegistration = {
  /** Accessible name and tooltip. */
  label: string;
  icon: ReactNode;
  onSelect: () => void;
};

/**
 * How the shell draws its bars. `segmented`: the shipped iOS-style tab bar with a selected surface. `bar`: the
 * slot bar, a 62px floating tab bar whose current tab turns gold, a dock and float slot 12px above it, and a menu
 * of 44px rows whose toggles say On or Off.
 */
export type MobileShellAppearance = 'segmented' | 'bar';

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

type Registered<T> = { id: number; value: T } | undefined;

type MobileShellStateValue = {
  chrome: RegisteredMobileShellChrome | undefined;
  status: Registered<MobileShellStatusRegistration>;
  session: Registered<MobileShellSessionRegistration>;
  floatAction: Registered<MobileShellFloatActionRegistration>;
  backCount: number;
  dockCount: number;
  searchOpen: boolean;
  menuOpen: boolean;
};

type MobileShellDispatchValue = {
  registerChrome: (id: number, chrome: MobileShellChromeRegistration) => void;
  unregisterChrome: (id: number) => void;
  registerStatus: (id: number, status: MobileShellStatusRegistration) => void;
  unregisterStatus: (id: number) => void;
  registerSession: (id: number, session: MobileShellSessionRegistration) => void;
  unregisterSession: (id: number) => void;
  registerFloatAction: (id: number, action: MobileShellFloatActionRegistration) => void;
  unregisterFloatAction: (id: number) => void;
  countBack: (delta: 1 | -1) => void;
  countDock: (delta: 1 | -1) => void;
  restoreMenuTriggerFocus: () => void;
  setSearchOpen: (open: boolean) => void;
  setMenuOpen: (open: boolean) => void;
};

const MobileShellStateContext = createContext<MobileShellStateValue | undefined>(undefined);
const MobileShellDispatchContext = createContext<MobileShellDispatchValue | undefined>(undefined);
const MobileShellTopBarToolContext = createContext<HTMLDivElement | null>(null);
const MobileShellTopBarBackContext = createContext<HTMLDivElement | null>(null);
const MobileShellDockContext = createContext<HTMLDivElement | null>(null);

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
  /** Brand mark shown in the leading slot when no back link or host session holds it. */
  brandMarkSrc?: string;
  /** Fallback top bar title; a page-level chrome registration may override it. */
  title: ReactNode;
  /** Show the floating Back to top button once the window has left the page top. */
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
  appearance?: MobileShellAppearance;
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
  appearance = 'segmented',
  children,
}: MobileShellProps) {
  const t = useTranslations(uiMessages);
  const [chrome, setChrome] = useState<RegisteredMobileShellChrome | undefined>(undefined);
  const [status, setStatus] = useState<Registered<MobileShellStatusRegistration>>(undefined);
  const [session, setSession] = useState<Registered<MobileShellSessionRegistration>>(undefined);
  const [floatAction, setFloatAction] = useState<Registered<MobileShellFloatActionRegistration>>(undefined);
  const [backCount, setBackCount] = useState(0);
  const [dockCount, setDockCount] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [topBarToolTarget, setTopBarToolTarget] = useState<HTMLDivElement | null>(null);
  const [topBarBackTarget, setTopBarBackTarget] = useState<HTMLDivElement | null>(null);
  const [dockTarget, setDockTarget] = useState<HTMLDivElement | null>(null);
  const menuTriggerNodeRef = useRef<HTMLButtonElement | null>(null);

  const registerChrome = useCallback((id: number, next: MobileShellChromeRegistration) => {
    setChrome({ id, ...next });
  }, []);
  const unregisterChrome = useCallback((id: number) => {
    setChrome((current) => (current?.id === id ? undefined : current));
  }, []);
  const registerStatus = useCallback((id: number, value: MobileShellStatusRegistration) => {
    setStatus({ id, value });
  }, []);
  const unregisterStatus = useCallback((id: number) => {
    setStatus((current) => (current?.id === id ? undefined : current));
  }, []);
  const registerSession = useCallback((id: number, value: MobileShellSessionRegistration) => {
    setSession({ id, value });
  }, []);
  const unregisterSession = useCallback((id: number) => {
    setSession((current) => (current?.id === id ? undefined : current));
  }, []);
  const registerFloatAction = useCallback((id: number, value: MobileShellFloatActionRegistration) => {
    setFloatAction({ id, value });
  }, []);
  const unregisterFloatAction = useCallback((id: number) => {
    setFloatAction((current) => (current?.id === id ? undefined : current));
  }, []);
  const countBack = useCallback((delta: 1 | -1) => setBackCount((count) => count + delta), []);
  const countDock = useCallback((delta: 1 | -1) => setDockCount((count) => count + delta), []);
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
  // A page that opens search itself owns whether the field shows.
  const searchExpanded = chrome?.search?.expanded;
  useEffect(() => {
    if (searchExpanded !== undefined) setSearchOpen(searchExpanded);
  }, [searchExpanded]);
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
    () => ({ chrome, status, session, floatAction, backCount, dockCount, searchOpen, menuOpen }),
    [chrome, status, session, floatAction, backCount, dockCount, searchOpen, menuOpen],
  );
  const dispatchValue = useMemo<MobileShellDispatchValue>(
    () => ({
      registerChrome,
      unregisterChrome,
      registerStatus,
      unregisterStatus,
      registerSession,
      unregisterSession,
      registerFloatAction,
      unregisterFloatAction,
      countBack,
      countDock,
      restoreMenuTriggerFocus,
      setSearchOpen,
      setMenuOpen,
    }),
    [
      countBack,
      countDock,
      registerChrome,
      registerFloatAction,
      unregisterFloatAction,
      registerSession,
      registerStatus,
      restoreMenuTriggerFocus,
      unregisterChrome,
      unregisterSession,
      unregisterStatus,
    ],
  );

  return (
    <MobileShellDispatchContext.Provider value={dispatchValue}>
      <MobileShellStateContext.Provider value={stateValue}>
        <MobileShellTopBarToolContext.Provider value={topBarToolTarget}>
        <MobileShellTopBarBackContext.Provider value={topBarBackTarget}>
        <MobileShellDockContext.Provider value={dockTarget}>
          {hideChrome ? null : (
            <MobileTopBar
              appearance={appearance}
              brand={brand}
              brandMarkSrc={brandMarkSrc}
              title={title}
              menuFooterItems={menuFooterItems}
              menuBadgeCount={menuBadgeCount}
              menuLabel={t('openSettings')}
              menuTriggerRef={setMenuTriggerNode}
              menuTitle={t('settings')}
              cancelLabel={t('cancel')}
              topBarToolRef={setTopBarToolTarget}
              topBarBackRef={setTopBarBackTarget}
            />
          )}
          {children}
          {hideChrome ? null : (
            <MobileFloatingLayer
              appearance={appearance}
              scrollToTop={scrollToTop}
              dockLabel={t('pageActions')}
              dockRef={setDockTarget}
            />
          )}
          {hideChrome ? null : (
            <MobileTabBar
              appearance={appearance}
              tabs={tabs}
              linkComponent={linkComponent}
              navigationLabel={navigationLabel ?? t('tabNavigation')}
            />
          )}
        </MobileShellDockContext.Provider>
        </MobileShellTopBarBackContext.Provider>
        </MobileShellTopBarToolContext.Provider>
      </MobileShellStateContext.Provider>
    </MobileShellDispatchContext.Provider>
  );
}

/* MobileShellChrome: page chrome registration; renders null and unregisters on unmount. */

let nextChromeRegistrationId = 0;

function useRegistrationId(): number {
  const idRef = useRef(0);
  if (idRef.current === 0) {
    nextChromeRegistrationId += 1;
    idRef.current = nextChromeRegistrationId;
  }
  return idRef.current;
}

/** Registers a value in one shell slot while mounted; the latest registration wins. */
function useSlotRegistration<T>(
  register: ((id: number, value: T) => void) | undefined,
  unregister: ((id: number) => void) | undefined,
  value: T,
): void {
  const id = useRegistrationId();
  useEffect(() => {
    if (!register) return;
    register(id, value);
  }, [id, register, value]);
  useEffect(() => {
    if (!unregister) return;
    return () => unregister(id);
  }, [id, unregister]);
}

/** Counts a mounted slot occupant so the shell can lay out around it. */
function useSlotPresence(count: ((delta: 1 | -1) => void) | undefined, present: boolean): void {
  useEffect(() => {
    if (!count || !present) return;
    count(1);
    return () => count(-1);
  }, [count, present]);
}

export function MobileShellChrome({ title, search, menu }: MobileShellChromeRegistration) {
  const dispatch = useMobileShellDispatch();
  const chrome = useMemo(() => ({ title, search, menu }), [menu, search, title]);
  useSlotRegistration(dispatch?.registerChrome, dispatch?.unregisterChrome, chrome);
  return null;
}

/** Shows the page's state on the line under the top bar title. */
export function MobileShellStatus({ label, shortLabel, tone, indicator, action }: MobileShellStatusRegistration) {
  const dispatch = useMobileShellDispatch();
  const status = useMemo(() => ({ label, shortLabel, tone, indicator, action }), [action, indicator, label, shortLabel, tone]);
  useSlotRegistration(dispatch?.registerStatus, dispatch?.unregisterStatus, status);
  return null;
}

/** Registers a host session: its way out and its state. See MobileShellSessionRegistration. */
export function MobileShellSession({ control, menuItem, status }: MobileShellSessionRegistration) {
  const dispatch = useMobileShellDispatch();
  const session = useMemo(() => ({ control, menuItem, status }), [control, menuItem, status]);
  useSlotRegistration(dispatch?.registerSession, dispatch?.unregisterSession, session);
  return null;
}

/**
 * Registers the page's one floating control, such as a map's Fit view, in the floating layer's end slot. It hides
 * while search is open, and stays under an open menu; unmount it to hide it otherwise.
 */
export function MobileShellFloatAction({ label, icon, onSelect }: MobileShellFloatActionRegistration) {
  const dispatch = useMobileShellDispatch();
  const action = useMemo(() => ({ label, icon, onSelect }), [icon, label, onSelect]);
  useSlotRegistration(dispatch?.registerFloatAction, dispatch?.unregisterFloatAction, action);
  return null;
}

/**
 * Renders the page's one tool, such as an issues drawer trigger, before the menu button. Search registers
 * through MobileShellChrome instead. Pass a button with the `c-mobile-topbar__action` class.
 */
export function MobileShellTopBarTool({ children }: { children?: ReactNode }) {
  const target = useContext(MobileShellTopBarToolContext);
  return target && children ? createPortal(children, target) : null;
}

/**
 * Renders a page's back control in the upper-left corner of the mobile top bar,
 * where it takes the place of the brand mark and of a host session's close
 * control. Pass a link or button with the `c-back-button` class.
 */
export function MobileShellTopBarBack({ children }: { children?: ReactNode }) {
  const target = useContext(MobileShellTopBarBackContext);
  const dispatch = useMobileShellDispatch();
  useSlotPresence(dispatch?.countBack, Boolean(children));
  return target && children ? createPortal(children, target) : null;
}

/**
 * Renders the page's task in the floating dock above the tab bar: labelled
 * MobileShellDockAction buttons, one of them primary.
 */
export function MobileShellDock({ children }: { children?: ReactNode }) {
  const target = useContext(MobileShellDockContext);
  const dispatch = useMobileShellDispatch();
  useSlotPresence(dispatch?.countDock, Boolean(children));
  return target && children ? createPortal(children, target) : null;
}

export type MobileShellDockActionProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  /** The page's main task; a dock shows at most one. Destructive says the task cannot go on, such as an expired session. */
  variant?: 'primary' | 'secondary' | 'destructive';
  /** Leading icon, replaced by a spinner while loading. */
  icon?: ReactNode;
  /** Busy: shows a spinner, disables the action and keeps its place and width. */
  loading?: boolean;
  /** Render the child element, such as a link, with the dock action's look. */
  asChild?: boolean;
};

/** A labelled pill button in the floating dock. */
export function MobileShellDockAction({
  variant = 'secondary',
  icon,
  loading = false,
  asChild = false,
  className,
  children,
  disabled,
  ...props
}: MobileShellDockActionProps) {
  const visual = loading ? <LoadingIcon /> : icon;
  const classes = cn(
    'c-mobile-dock__action',
    variant === 'primary' && 'c-mobile-dock__action--primary',
    variant === 'destructive' && 'c-mobile-dock__action--destructive',
    className,
  );

  if (asChild) {
    return (
      <Slot.Root {...props} className={classes} data-variant={variant}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      type="button"
      {...props}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {visual}
      <span className="c-mobile-dock__label">{children}</span>
    </button>
  );
}

/* Topbar */

type MobileTopBarProps = {
  appearance: MobileShellAppearance;
  brand?: ReactNode;
  brandMarkSrc?: string;
  title: ReactNode;
  menuFooterItems: readonly MobileShellMenuItem[];
  menuBadgeCount?: number;
  menuLabel: string;
  menuTriggerRef?: Ref<HTMLButtonElement>;
  menuTitle: string;
  cancelLabel: string;
  topBarToolRef: (node: HTMLDivElement | null) => void;
  topBarBackRef: (node: HTMLDivElement | null) => void;
};

/**
 * Three slots with a fixed budget: one leading control, the centred title with its status line, and up to two
 * trailing tools (the page's tool or search, then the menu). Both sides keep the same width, so the title stays
 * on the bar's centre on every page. Tasks go to the floating dock instead.
 */
function MobileTopBar({
  appearance,
  brand,
  brandMarkSrc,
  title,
  menuFooterItems,
  menuBadgeCount,
  menuLabel,
  menuTriggerRef,
  menuTitle,
  cancelLabel,
  topBarToolRef,
  topBarBackRef,
}: MobileTopBarProps) {
  const state = useMobileShellState();
  const dispatch = useMobileShellDispatch();

  const chrome = state?.chrome;
  const search = chrome?.search;
  const menu = chrome?.menu;
  const session = state?.session?.value;
  const hasBack = (state?.backCount ?? 0) > 0;
  const sessionInMenu = Boolean(session) && hasBack;
  const searchOpen = state?.searchOpen ?? false;
  const menuOpen = state?.menuOpen ?? false;
  const showMenuButton = Boolean(menu) || menuFooterItems.length > 0 || sessionInMenu;
  const resolvedTitle = chrome?.title ?? title;
  const statusLine = [state?.status?.value, session?.status].filter(
    (item): item is MobileShellStatusRegistration => item !== undefined,
  );
  const menuItems = useMemo<readonly MobileShellMenuItem[]>(() => {
    const pageItems = menu?.items ?? [];
    if (!session || !hasBack) return pageItems;
    return pageItems.length > 0
      ? [session.menuItem, { kind: 'separator', key: 'mobile-shell-session-separator' }, ...pageItems]
      : [session.menuItem];
  }, [hasBack, menu?.items, session]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreSearchFocusRef = useRef(false);

  const pageOwnsSearch = search?.expanded !== undefined;
  function closeSearch(): void {
    if (pageOwnsSearch) {
      search?.onCancel?.();
      return;
    }
    restoreSearchFocusRef.current = true;
    dispatch?.setSearchOpen(false);
  }

  useEffect(() => {
    if (searchOpen || !restoreSearchFocusRef.current) return;
    restoreSearchFocusRef.current = false;
    searchTriggerRef.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  return (
    <header className="c-mobile-topbar c-app-entrance__topbar c-app-entrance__cascade" data-appearance={appearance}>
      <div className="c-mobile-topbar__start">
        {brandMarkSrc && !hasBack && !session ? (
          <span className="c-mobile-topbar__mark" aria-hidden="true">
            <img src={brandMarkSrc} alt="" width="96" height="96" />
          </span>
        ) : null}
        <div className="c-mobile-topbar__back" ref={topBarBackRef} />
        {session && !hasBack ? session.control : null}
      </div>
      {searchOpen && search ? (
        <MobileSearchField
          ref={searchInputRef}
          search={search}
          onCancel={closeSearch}
        />
      ) : (
        <div className="c-mobile-topbar__heading">
          <h1 className="c-mobile-topbar__title">
            {brand ? <span className="c-mobile-topbar__brand">{brand} </span> : null}
            <span className="c-mobile-shell-title__page">{resolvedTitle}</span>
          </h1>
          <MobileStatusLine items={statusLine} />
        </div>
      )}
      <div className="c-mobile-topbar__actions" data-search-open={searchOpen && search ? true : undefined}>
        <div className="c-mobile-topbar__tool" ref={topBarToolRef} />
        {search && (searchOpen || !pageOwnsSearch) ? (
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
            appearance={appearance}
            open={menuOpen}
            onOpenChange={(open) => dispatch?.setMenuOpen(open)}
            label={menu?.label ?? menuTitle}
            triggerLabel={menu?.triggerLabel?.(menu.badgeCount ?? menuBadgeCount) ?? menuLabel}
            badgeCount={menu?.badgeCount ?? menuBadgeCount}
            items={menuItems}
            footerItems={menuFooterItems}
            triggerRef={menuTriggerRef}
            variant={menu?.variant}
          />
        ) : null}
      </div>
    </header>
  );
}

const STATUS_SEPARATOR = '\u00b7';

/**
 * The line under the title. It is a polite live region, so later state changes are announced without stealing
 * focus. It exists only while a page or session registers a status, so other pages carry no empty region.
 */
function MobileStatusLine({ items }: { items: readonly MobileShellStatusRegistration[] }) {
  if (items.length === 0) return null;
  return (
    <div className="c-mobile-topbar__status" role="status" aria-live="polite">
      {items.map((item, index) => (
        <span key={index} className="c-mobile-topbar__status-item" data-tone={item.tone ?? 'neutral'}>
          {index > 0 ? <span className="c-mobile-topbar__status-separator" aria-hidden="true">{STATUS_SEPARATOR}</span> : null}
          {item.indicator && (index === 0 || item.shortLabel === undefined) ? (
            <span className="c-mobile-topbar__status-dot" aria-hidden="true" />
          ) : null}
          <span className="c-mobile-topbar__status-label">
            {items.length > 1 && item.shortLabel !== undefined ? item.shortLabel : item.label}
          </span>
          {item.action ? (
            <button
              type="button"
              className="c-mobile-topbar__status-action"
              aria-label={item.action.ariaLabel}
              aria-disabled={item.action.pending || undefined}
              onClick={item.action.pending ? undefined : item.action.onSelect}
            >
              {item.action.label}
            </button>
          ) : null}
        </span>
      ))}
    </div>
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
          {...codePointLimit(search.maximumCodePoints)}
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
            data-icon={search.resetIcon ?? 'reset'}
            aria-label={search.resetLabel ?? t('clearSearch')}
            title={search.resetLabel ?? t('clearSearch')}
            onClick={resetSearch}
          >
            {search.resetIcon === 'clear' ? <X aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* Collapsible menu: iOS-style local popover anchored to the topbar menu button */

type MobileMenuProps = {
  appearance: MobileShellAppearance;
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
  variant?: MobileShellMenuRegistration['variant'];
};

function MobileMenu({
  appearance,
  open,
  onOpenChange,
  label,
  triggerLabel,
  badgeCount,
  items,
  footerItems,
  triggerRef,
  variant,
}: MobileMenuProps) {
  const t = useTranslations(uiMessages);
  const bar = appearance === 'bar';
  // The slot bar's toggles say On or Off at the row's end instead of drawing a switch.
  const render = (item: MobileShellMenuItem) => renderMobileMenuItem(
    item,
    bar ? { on: t('toggleOn'), off: t('toggleOff') } : undefined,
  );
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
          // The slot bar's menu hangs 6px under the bar and 10px from the screen's edge.
          sideOffset={bar ? 18 : 6}
          alignOffset={bar ? -2 : 0}
          collisionPadding={bar ? 10 : 12}
          className="c-mobile-menu"
          data-appearance={appearance}
          data-variant={variant}
          aria-label={label}
        >
          {items.map(render)}
          {items.length > 0 && footerItems.length > 0 ? (
            <DropdownMenuPrimitive.Separator className="c-mobile-menu__separator" />
          ) : null}
          {footerItems.map(render)}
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

function renderMobileMenuItem(
  item: MobileShellMenuItem,
  toggleState?: Readonly<{ on: string; off: string }>,
): ReactNode {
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
          {toggleState ? (
            <span className="c-mobile-menu__trailing" aria-hidden="true">
              {item.checked ? toggleState.on : toggleState.off}
            </span>
          ) : (
            <span className="c-mobile-menu__switch" aria-hidden="true" />
          )}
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
          data-tone={item.tone}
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
  appearance: MobileShellAppearance;
  tabs: readonly MobileShellTab[];
  linkComponent: MobileShellLinkComponent;
  navigationLabel: string;
};

function MobileTabBar({ appearance, tabs, linkComponent: Link, navigationLabel }: MobileTabBarProps) {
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
        <DocumentLink
          key={tab.key}
          className={className}
          href={tab.href}
          aria-label={tab.ariaLabel ?? tab.label}
          aria-current={tab.active ? 'page' : undefined}
          target={tab.target}
          rel={tab.rel}
        >
          {content}
        </DocumentLink>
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
    <div className="c-mobile-navigation c-app-entrance__navigation" data-appearance={appearance}>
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

/**
 * The floating layer above the tab bar: the page's dock, centred, and Back to top at the end. Both share one
 * height and surface so they read as one layer.
 */
function MobileFloatingLayer({
  appearance,
  scrollToTop,
  dockLabel,
  dockRef,
}: {
  appearance: MobileShellAppearance;
  scrollToTop: boolean;
  dockLabel: string;
  dockRef: (node: HTMLDivElement | null) => void;
}) {
  const state = useMobileShellState();
  const searchOpen = state?.searchOpen ?? false;
  const hasDock = (state?.dockCount ?? 0) > 0;
  const floatAction = state?.floatAction?.value;
  // A page's own float action takes the end slot from Back to top.
  const scrollTopVisible = useScrollTopVisibility(scrollToTop && !floatAction);
  const showScrollTop = scrollToTop && !floatAction && !searchOpen && scrollTopVisible;

  return (
    <div className="c-mobile-float" data-appearance={appearance}>
      {hasDock ? (
        <div className="c-mobile-dock" role="toolbar" aria-label={dockLabel} ref={dockRef} />
      ) : null}
      {floatAction && !searchOpen ? (
        <button
          type="button"
          className="c-mobile-float__top c-mobile-float__action"
          aria-label={floatAction.label}
          title={floatAction.label}
          onClick={floatAction.onSelect}
        >
          {floatAction.icon}
        </button>
      ) : null}
      {showScrollTop ? <ScrollTopAction /> : null}
    </div>
  );
}

function ScrollTopAction() {
  const t = useTranslations(uiMessages);
  const handleClick = useCallback(() => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  return (
    <button
      type="button"
      className="c-mobile-float__top"
      aria-label={t('backToTop')}
      title={t('backToTop')}
      onClick={handleClick}
    >
      <ArrowUpToLine aria-hidden="true" />
    </button>
  );
}
