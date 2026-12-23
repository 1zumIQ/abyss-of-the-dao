// @vitest-environment jsdom

import { LocaleProvider } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { PageLink } from '@daoyuan/ui/page-link';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

describe.each([
  { name: 'PageLink', Link: PageLink },
  { name: 'DocumentLink', Link: DocumentLink },
])('$name', ({ Link }) => {
  it('leads to the page in the language of an addressed surface', () => {
    render(<LocaleProvider initialLocale="zh" localeAddress=""><Link href="/workshop/packages/x">Snow</Link></LocaleProvider>);

    expect(screen.getByRole('link', { name: 'Snow' })).toHaveAttribute('href', '/workshop/zh/packages/x');
  });

  it('keeps the address on a surface whose pages do not name their language', () => {
    render(<LocaleProvider initialLocale="zh"><Link href="/workshop/packages/x">Snow</Link></LocaleProvider>);

    expect(screen.getByRole('link', { name: 'Snow' })).toHaveAttribute('href', '/workshop/packages/x');
  });
});
