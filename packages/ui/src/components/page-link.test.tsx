// @vitest-environment jsdom

import { LocaleProvider } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { PageLink, usePageRouter } from '@daoyuan/ui/page-link';
import { render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const router = vi.hoisted(() => ({ prefetch: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

describe.each([
  { name: 'PageLink', Link: PageLink },
  { name: 'DocumentLink', Link: DocumentLink },
])('$name', ({ Link }) => {
  it('leads to the page in the language of an addressed surface', () => {
    render(<LocaleProvider initialLocale="zh" localizesLinks><Link href="/workshop/packages/x">Snow</Link></LocaleProvider>);

    expect(screen.getByRole('link', { name: 'Snow' })).toHaveAttribute('href', '/workshop/zh/packages/x');
  });

  it('keeps the address on a surface whose pages do not name their language', () => {
    render(<LocaleProvider initialLocale="zh"><Link href="/workshop/packages/x">Snow</Link></LocaleProvider>);

    expect(screen.getByRole('link', { name: 'Snow' })).toHaveAttribute('href', '/workshop/packages/x');
  });
});

describe('usePageRouter', () => {
  it.each(['prefetch', 'push', 'replace'] as const)('%s opens the address a link there would', (method) => {
    const { result } = renderHook(usePageRouter, {
      wrapper: ({ children }) => <LocaleProvider initialLocale="zh" localizesLinks>{children}</LocaleProvider>,
    });

    result.current[method]('/v54/lore?q=剑');

    expect(router[method]).toHaveBeenCalledExactlyOnceWith('/zh/v54/lore?q=剑');
  });
});
