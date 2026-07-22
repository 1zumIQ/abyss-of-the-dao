'use client';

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

interface NavItem {
  href: Route;
  label: string;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/workshop' as Route,
    label: '公开目录',
    isActive: (pathname) =>
      pathname === '/workshop' ||
      pathname.startsWith('/workshop/packages') ||
      pathname.startsWith('/workshop/publishers'),
  },
  {
    href: '/workshop/configurations' as Route,
    label: '本地预览',
    isActive: (pathname) => pathname.startsWith('/workshop/configurations'),
  },
  {
    href: '/workshop/dashboard' as Route,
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
            >
              <SheetHeader>
                <SheetTitle>创意工坊</SheetTitle>
                <SheetDescription className="sr-only">
                  选择创意工坊区域或返回 Wiki。
                </SheetDescription>
              </SheetHeader>
              <nav className="c-workshop-sheet__nav" aria-label="Workshop 移动端导航">
                {NAV_ITEMS.map((item) => (
                  <SheetClose asChild key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={item.isActive(pathname) ? 'page' : undefined}
                    >
                      {item.label}
                    </Link>
                  </SheetClose>
                ))}
                <SheetClose asChild>
                  <a href="/">返回 Wiki</a>
                </SheetClose>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
