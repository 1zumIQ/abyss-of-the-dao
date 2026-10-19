import { renderToStaticMarkup } from 'react-dom/server';
import { within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import { LocaleProvider } from '@daoyuan/i18n/react';
import PageNotFound from './not-found';

describe('Wiki locale not-found page', () => {
  it.each([
    ['en', 'This page could not be found', 'Return to the default version'],
    ['zh', '未找到这个页面', '返回默认版本'],
  ] as const)('renders %s recovery content in the server response', (locale, message, recoveryLabel) => {
    const html = renderToStaticMarkup(
      <LocaleProvider initialLocale={locale}>
        <PageNotFound />
      </LocaleProvider>,
    );
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.textContent).toContain(message);
    const recoveryLink = within(container).getByRole('link', { name: recoveryLabel });
    expect(recoveryLink.getAttribute('href')).toBe(`/${DEFAULT_VERSION_KEY}`);
  });
});
