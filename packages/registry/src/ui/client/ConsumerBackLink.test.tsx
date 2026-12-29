/** @vitest-environment jsdom */

import { stubNavigationHistory } from '@daoyuan/config/testing/next-navigation';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { ConsumerBackLink } from './ConsumerBackLink';

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean | null;
  }>) => <a {...props} href={href}>{children}</a>,
}));

function renderLink(locale: Locale = 'en') {
  const label = translate(registryMessages, locale, 'back_to_directory');
  render(
    <LocaleProvider initialLocale={locale} localeAddress="/workshop">
      <ConsumerBackLink fallbackHref={'/workshop' as Route}>{label}</ConsumerBackLink>
    </LocaleProvider>,
  );
  return screen.getByRole('link', { name: label });
}

describe('ConsumerBackLink', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns to the directory entry past detours, keeping its sort', () => {
    const go = stubNavigationHistory([
      '/workshop?sort=latest',
      '/workshop/packages/mod%3Aa',
      '/workshop/publishers/pub-a',
      '/workshop/packages/mod%3Ab',
    ]);

    expect(fireEvent.click(renderLink())).toBe(false);
    expect(go).toHaveBeenCalledWith(-3);
  });

  it('returns to the Chinese directory without skipping back to an older English visit', () => {
    const go = stubNavigationHistory([
      '/workshop?sort=latest',
      '/workshop/zh?type=mod&sort=downloads',
      '/workshop/zh/packages/mod%3Aa',
    ]);

    fireEvent.click(renderLink('zh'));

    expect(go).toHaveBeenCalledWith(-1);
  });

  it('navigates to the directory when the session holds no directory entry', () => {
    const go = stubNavigationHistory(['/workshop/packages/mod%3Aa', '/workshop/packages/mod%3Ab']);

    const link = renderLink();
    expect(link).toHaveAttribute('href', '/workshop');
    expect(fireEvent.click(link)).toBe(true);
    expect(go).not.toHaveBeenCalled();
  });
});
