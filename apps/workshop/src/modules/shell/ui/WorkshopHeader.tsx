'use client';

import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import { Button } from '@daoyuan/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@daoyuan/ui/sheet';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { WorkshopNavIcon, type WorkshopNavIconName } from './WorkshopNavIcon';

interface NavItem {
  href: Route;
  icon: WorkshopNavIconName;
  label: string;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/workshop' as Route,
    icon: 'catalog',
    label: '公开目录',
    isActive: (pathname) =>
      pathname === '/workshop' ||
      pathname.startsWith('/workshop/packages') ||
      pathname.startsWith('/workshop/publishers'),
  },
  {
    href: '/workshop/configurations' as Route,
    icon: 'preview',
    label: '本地预览',
    isActive: (pathname) => pathname.startsWith('/workshop/configurations'),
  },
  {
    href: '/workshop/dashboard' as Route,
    icon: 'authoring',
    label: '创作中心',
    isActive: (pathname) =>
      pathname.startsWith('/workshop/dashboard') ||
      pathname.startsWith('/workshop/drafts') ||
      pathname.startsWith('/workshop/create'),
  },
];

export function WorkshopHeader() {
  const pathname = usePathname() ?? '';
  const creatorActive = NAV_ITEMS[2].isActive(pathname);
  const [settingsReturnTo, setSettingsReturnTo] = useState<string>();

  function openAccountSettings(): void {
    setSettingsReturnTo(normalizeAuthReturnToLocation(window.location) ?? '/workshop');
  }

  function changeAccountSettingsOpen(open: boolean): void {
    if (!open) setSettingsReturnTo(undefined);
  }

  return (
    <header className="c-workshop-header">
      <div className="c-workshop-header__inner">
        <Link className="c-workshop-brand" href="/workshop">
          <strong>创意工坊</strong>
        </Link>

        <nav className="c-workshop-header__nav" aria-label="Workshop 主导航">
          {NAV_ITEMS.slice(0, 2).map((item) => (
            <Link
              key={item.href}
              className="c-workshop-nav-link"
              href={item.href}
              aria-current={item.isActive(pathname) ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
          <a className="c-workshop-nav-link" href="/">返回 Wiki</a>
          <button
            type="button"
            className="c-workshop-nav-link c-workshop-nav-action"
            aria-haspopup="dialog"
            onClick={openAccountSettings}
          >
            设置
          </button>
          {NAV_ITEMS.slice(2).map((item) => (
            <Link
              key={item.href}
              className="c-workshop-nav-link"
              href={item.href}
              aria-current={item.isActive(pathname) ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="c-workshop-header__mobile">
          {!creatorActive ? (
            <Button asChild size="sm">
              <Link href={{ pathname: '/workshop/dashboard' }}>创作中心</Link>
            </Button>
          ) : null}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon-sm" aria-label="打开导航菜单">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M2 4h12M2 8h12M2 12h12"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="c-workshop-sheet"
              aria-label="导航菜单"
              showCloseButton={false}
            >
              <SheetHeader className="c-workshop-sheet__head">
                <div className="c-workshop-sheet__intro">
                  <SheetTitle className="c-workshop-sheet__title">创意工坊</SheetTitle>
                  <SheetDescription className="c-workshop-sheet__description">
                    浏览、发布和管理《道渊》的官方 DLC 与社区 MOD。
                  </SheetDescription>
                </div>
                <SheetClose asChild>
                  <Button
                    className="c-workshop-sheet__close"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="关闭导航菜单"
                  >
                    <WorkshopNavIcon name="close" aria-hidden="true" />
                  </Button>
                </SheetClose>
              </SheetHeader>
              <nav className="c-workshop-sheet__nav" aria-label="Workshop 移动端导航">
                <div className="c-workshop-sheet__primary">
                  {NAV_ITEMS.map((item) => (
                    <SheetClose asChild key={item.href}>
                      <Link
                        className="c-workshop-sheet__link"
                        href={item.href}
                        aria-current={item.isActive(pathname) ? 'page' : undefined}
                      >
                        <WorkshopNavIcon
                          className="c-workshop-sheet__link-icon"
                          name={item.icon}
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                        <WorkshopNavIcon
                          className="c-workshop-sheet__chevron"
                          name="chevron"
                          aria-hidden="true"
                        />
                      </Link>
                    </SheetClose>
                  ))}
                </div>
                <div className="c-workshop-sheet__exit">
                  <SheetClose asChild>
                    <button
                      type="button"
                      className="c-workshop-sheet__link"
                      aria-haspopup="dialog"
                      onClick={openAccountSettings}
                    >
                      <WorkshopNavIcon
                        className="c-workshop-sheet__link-icon"
                        name="settings"
                        aria-hidden="true"
                      />
                      <span>设置</span>
                      <WorkshopNavIcon
                        className="c-workshop-sheet__chevron"
                        name="chevron"
                        aria-hidden="true"
                      />
                    </button>
                  </SheetClose>
                  <SheetClose asChild>
                    <a className="c-workshop-sheet__link" href="/">
                      <WorkshopNavIcon
                        className="c-workshop-sheet__link-icon"
                        name="wiki"
                        aria-hidden="true"
                      />
                      <span>返回 Wiki</span>
                      <WorkshopNavIcon
                        className="c-workshop-sheet__chevron"
                        name="chevron"
                        aria-hidden="true"
                      />
                    </a>
                  </SheetClose>
                </div>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
      {settingsReturnTo ? (
        <WorkshopAccountSettingsDialog
          open
          onOpenChange={changeAccountSettingsOpen}
          returnTo={settingsReturnTo}
        />
      ) : null}
    </header>
  );
}
