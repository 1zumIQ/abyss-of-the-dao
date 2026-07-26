'use client';

import { Search, SlidersHorizontal } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from '@daoyuan/ui/badge';
import { Separator } from '@daoyuan/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@daoyuan/ui/sheet';

/* --------------------------------------------------------------------------
 * 公共契约
 * ------------------------------------------------------------------------ */

export type MobileShellTab = {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  active?: boolean;
  /** Render as a plain anchor (full navigation) instead of the injected link component. */
  external?: boolean;
  target?: string;
  rel?: string;
  hidden?: boolean;
};

export type MobileShellSearchRegistration = {
  /** Accessible label of the search input, e.g. "搜索人物". */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
};

export type MobileShellMenuRegistration = {
  title: string;
  description?: ReactNode;
  content: ReactNode;
  badgeCount?: number;
};

export type MobileShellChromeRegistration = {
  title?: ReactNode;
  search?: MobileShellSearchRegistration;
  menu?: MobileShellMenuRegistration;
};

export type MobileShellLinkComponentProps = {
  href: string;
  className?: string;
  children?: ReactNode;
  'aria-current'?: 'page' | undefined;
};

export type MobileShellLinkComponent = ComponentType<MobileShellLinkComponentProps>;

/* --------------------------------------------------------------------------
 * Context(state / dispatch 分离,避免注册方因状态变化重渲染)
 * ------------------------------------------------------------------------ */

type RegisteredMobileShellChrome = MobileShellChromeRegistration & { id: number };

type MobileShellStateValue = {
  chrome: RegisteredMobileShellChrome | undefined;
  searchOpen: boolean;
  menuOpen: boolean;
};

type MobileShellDispatchValue = {
  registerChrome: (id: number, chrome: MobileShellChromeRegistration) => void;
  unregisterChrome: (id: number) => void;
  setSearchOpen: (open: boolean) => void;
  setMenuOpen: (open: boolean) => void;
};

const MobileShellStateContext = createContext<MobileShellStateValue | undefined>(undefined);
const MobileShellDispatchContext = createContext<MobileShellDispatchValue | undefined>(undefined);

function useMobileShellState(): MobileShellStateValue | undefined {
  return useContext(MobileShellStateContext);
}

function useMobileShellDispatch(): MobileShellDispatchValue | undefined {
  return useContext(MobileShellDispatchContext);
}

/* --------------------------------------------------------------------------
 * MobileShell — Provider + 顶栏 + 内容 + 底部标签栏
 * ------------------------------------------------------------------------ */

export type MobileShellProps = {
  tabs: readonly MobileShellTab[];
  /** Fallback top bar title; a page-level chrome registration may override it. */
  title: ReactNode;
  /** Content pinned to the bottom of the collapse menu, below a separator (e.g. 设置). */
  menuFooter?: ReactNode;
  linkComponent: MobileShellLinkComponent;
  /** Hide top bar and tab bar (e.g. embed or focused-editor routes). */
  hideChrome?: boolean;
  navigationLabel?: string;
  menuLabel?: string;
  /** Sheet title when the page registered no menu of its own. */
  menuTitle?: string;
  cancelLabel?: string;
  children?: ReactNode;
};

export function MobileShell({
  tabs,
  title,
  menuFooter,
  linkComponent,
  hideChrome = false,
  navigationLabel = '标签导航',
  menuLabel = '打开筛选与设置菜单',
  menuTitle = '设置',
  cancelLabel = '取消',
  children,
}: MobileShellProps) {
  const [chrome, setChrome] = useState<RegisteredMobileShellChrome | undefined>(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const registerChrome = useCallback((id: number, next: MobileShellChromeRegistration) => {
    setChrome({ id, ...next });
  }, []);
  const unregisterChrome = useCallback((id: number) => {
    setChrome((current) => (current?.id === id ? undefined : current));
  }, []);

  useEffect(() => {
    if (!chrome?.search) setSearchOpen(false);
  }, [chrome?.search]);
  useEffect(() => {
    if (!chrome?.menu && !menuFooter) setMenuOpen(false);
  }, [chrome?.menu, menuFooter]);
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
    () => ({ registerChrome, unregisterChrome, setSearchOpen, setMenuOpen }),
    [registerChrome, unregisterChrome],
  );

  return (
    <MobileShellDispatchContext.Provider value={dispatchValue}>
      <MobileShellStateContext.Provider value={stateValue}>
        {hideChrome ? null : (
          <MobileTopBar
            title={title}
            menuFooter={menuFooter}
            menuLabel={menuLabel}
            menuTitle={menuTitle}
            cancelLabel={cancelLabel}
          />
        )}
        {children}
        {hideChrome ? null : (
          <MobileTabBar
            tabs={tabs}
            linkComponent={linkComponent}
            navigationLabel={navigationLabel}
          />
        )}
      </MobileShellStateContext.Provider>
    </MobileShellDispatchContext.Provider>
  );
}

/* --------------------------------------------------------------------------
 * MobileShellChrome — 页面级 chrome 注册(渲染 null,卸载自动注销)
 * ------------------------------------------------------------------------ */

let nextChromeRegistrationId = 0;

export function MobileShellChrome({ title, search, menu }: MobileShellChromeRegistration) {
  const dispatch = useMobileShellDispatch();
  const idRef = useRef(0);
  if (idRef.current === 0) {
    nextChromeRegistrationId += 1;
    idRef.current = nextChromeRegistrationId;
  }

  const registerChrome = dispatch?.registerChrome;
  useEffect(() => {
    if (!registerChrome) return;
    registerChrome(idRef.current, { title, search, menu });
  });

  const unregisterChrome = dispatch?.unregisterChrome;
  useEffect(() => {
    if (!unregisterChrome) return;
    const id = idRef.current;
    return () => unregisterChrome(id);
  }, [unregisterChrome]);

  return null;
}

/* --------------------------------------------------------------------------
 * 顶栏
 * ------------------------------------------------------------------------ */

type MobileTopBarProps = {
  title: ReactNode;
  menuFooter?: ReactNode;
  menuLabel: string;
  menuTitle: string;
  cancelLabel: string;
};

function MobileTopBar({
  title,
  menuFooter,
  menuLabel,
  menuTitle,
  cancelLabel,
}: MobileTopBarProps) {
  const state = useMobileShellState();
  const dispatch = useMobileShellDispatch();

  const chrome = state?.chrome;
  const search = chrome?.search;
  const menu = chrome?.menu;
  const searchOpen = state?.searchOpen ?? false;
  const menuOpen = state?.menuOpen ?? false;
  const showMenuButton = Boolean(menu) || Boolean(menuFooter);

  return (
    <header className="c-mobile-topbar">
      {searchOpen && search ? (
        <div className="c-mobile-topbar__search" role="search">
          <div className="c-mobile-topbar__search-field">
            <Search aria-hidden="true" className="c-mobile-topbar__search-icon" />
            <input
              autoFocus
              className="c-mobile-topbar__search-input"
              type="search"
              aria-label={search.label}
              placeholder={search.placeholder}
              value={search.value}
              onChange={(event) => search.onValueChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') dispatch?.setSearchOpen(false);
              }}
            />
          </div>
          <button
            type="button"
            className="c-mobile-topbar__search-cancel"
            onClick={() => dispatch?.setSearchOpen(false)}
          >
            {cancelLabel}
          </button>
        </div>
      ) : (
        <>
          <div className="c-mobile-topbar__title">{chrome?.title ?? title}</div>
          <div className="c-mobile-topbar__actions">
            {search ? (
              <button
                type="button"
                className="c-mobile-topbar__action"
                aria-label={search.label}
                onClick={() => dispatch?.setSearchOpen(true)}
              >
                <Search aria-hidden="true" />
              </button>
            ) : null}
            {showMenuButton ? (
              <button
                type="button"
                className="c-mobile-topbar__action"
                aria-label={menuLabel}
                aria-haspopup="dialog"
                onClick={() => dispatch?.setMenuOpen(true)}
              >
                <SlidersHorizontal aria-hidden="true" />
                {menu?.badgeCount ? (
                  <Badge variant="secondary" className="c-mobile-topbar__action-badge">
                    {menu.badgeCount}
                  </Badge>
                ) : null}
              </button>
            ) : null}
          </div>
        </>
      )}
      <MobileMenuSheet
        open={menuOpen}
        onOpenChange={(open) => dispatch?.setMenuOpen(open)}
        menu={menu}
        fallbackTitle={menuTitle}
        footer={menuFooter}
      />
    </header>
  );
}

/* --------------------------------------------------------------------------
 * 折叠菜单(底部 Sheet)
 * ------------------------------------------------------------------------ */

type MobileMenuSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: MobileShellMenuRegistration | undefined;
  fallbackTitle: string;
  footer?: ReactNode;
};

function MobileMenuSheet({
  open,
  onOpenChange,
  menu,
  fallbackTitle,
  footer,
}: MobileMenuSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="c-mobile-menu"
        aria-label={menu?.title ?? fallbackTitle}
        // Radix 默认把 aria-describedby 指向 Description；无描述时显式置空以免触发 a11y 警告
        {...(menu?.description === undefined ? { 'aria-describedby': undefined } : {})}
      >
        <SheetHeader className="c-mobile-menu__header">
          <SheetTitle>{menu?.title ?? fallbackTitle}</SheetTitle>
          {menu?.description ? (
            <SheetDescription>{menu.description}</SheetDescription>
          ) : null}
        </SheetHeader>
        {menu?.content ? (
          <div
            className="c-mobile-menu__body"
            onClickCapture={(event) => {
              if (event.target instanceof Element && event.target.closest('a[href]')) {
                onOpenChange(false);
              }
            }}
          >
            {menu.content}
          </div>
        ) : null}
        {footer ? (
          <div className="c-mobile-menu__footer">
            <Separator className="c-mobile-menu__separator" />
            {footer}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/* --------------------------------------------------------------------------
 * 底部分段控件标签栏(iOS Segmented Control)
 * ------------------------------------------------------------------------ */

type MobileTabBarProps = {
  tabs: readonly MobileShellTab[];
  linkComponent: MobileShellLinkComponent;
  navigationLabel: string;
};

function MobileTabBar({ tabs, linkComponent: Link, navigationLabel }: MobileTabBarProps) {
  const visibleTabs = tabs.filter((tab) => !tab.hidden);

  return (
    <nav className="c-mobile-tabbar" aria-label={navigationLabel}>
      {visibleTabs.map((tab) => {
        const Icon = tab.icon;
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
              className="c-mobile-tabbar__item"
              href={tab.href}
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
            className="c-mobile-tabbar__item"
            aria-current={tab.active ? 'page' : undefined}
          >
            {content}
          </Link>
        );
      })}
    </nav>
  );
}
