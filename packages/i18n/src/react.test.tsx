// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { defineMessages, selectMessage } from '@daoyuan/i18n/core';
import { LocaleProvider, LocalizedMessage, useLocale, useTranslations } from '@daoyuan/i18n/react';

const messages = defineMessages({
  en: { heading: 'Account', selectChinese: 'Use Chinese' },
  zh: { heading: '账户', selectChinese: '切换为中文' },
});

function Example() {
  const t = useTranslations(messages);
  const { setLocale } = useLocale();
  return (
    <>
      <h1><LocalizedMessage message={selectMessage(messages, 'heading')} /></h1>
      <button onClick={() => setLocale('zh')}>{t('selectChinese')}</button>
      <button onClick={() => setLocale('en')}>English</button>
    </>
  );
}

beforeEach(() => {
  setClientLocale('en');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  document.documentElement.lang = 'en';
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  setClientLocale('en');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

describe('React locale delivery', () => {
  it('renders the request locale on the server and keeps it during hydration', async () => {
    const onLocaleChange = vi.fn();
    const content = <LocaleProvider initialLocale="zh" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>;
    const container = document.createElement('div');
    container.innerHTML = renderToString(content);
    expect(within(container).getByRole('heading', { name: '账户' })).toBeTruthy();
    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    try {
      await act(() => {
        root = hydrateRoot(container, content, { onRecoverableError });
      });
      expect(within(container).getByRole('heading', { name: '账户' })).toBeTruthy();
      expect(document.documentElement.lang).toBe('zh');
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(onLocaleChange).not.toHaveBeenCalled();
    } finally {
      await act(() => root?.unmount());
    }
  });

  it('hydrates a standalone English render before applying its saved cookie', async () => {
    document.cookie = 'daoyuan.locale=zh; Path=/';
    const container = document.createElement('div');
    container.innerHTML = renderToString(<LocaleProvider><Example /></LocaleProvider>);
    expect(within(container).getByRole('heading', { name: 'Account' })).toBeTruthy();
    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    try {
      await act(() => {
        root = hydrateRoot(container, <LocaleProvider><Example /></LocaleProvider>, { onRecoverableError });
      });
      expect(within(container).getByRole('heading', { name: '账户' })).toBeTruthy();
      expect(document.documentElement.lang).toBe('zh');
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      await act(() => root?.unmount());
    }
  });

  it('updates visible copy and requests one refresh for a persisted language change', () => {
    const onLocaleChange = vi.fn();
    const { rerender } = render(<LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
    expect(document.cookie).toBe('daoyuan.locale=zh');
    expect(onLocaleChange).toHaveBeenCalledExactlyOnceWith('zh');

    rerender(<LocaleProvider initialLocale="zh" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: '切换为中文' }));
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(onLocaleChange).toHaveBeenCalledOnce();
  });

  it('accepts a new server locale without requesting another refresh', () => {
    const onLocaleChange = vi.fn();
    const { rerender } = render(<LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    rerender(<LocaleProvider initialLocale="zh" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
    expect(onLocaleChange).not.toHaveBeenCalled();
  });

  it('shows same-page locale changes without initiating another refresh', () => {
    const onLocaleChange = vi.fn();
    render(<LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
    expect(onLocaleChange).not.toHaveBeenCalled();
  });

  it('changes page text without refreshing when cookies cannot be saved', () => {
    document.cookie = 'daoyuan.locale=en; Path=/';
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
    const onLocaleChange = vi.fn();
    render(<LocaleProvider initialLocale="en" onLocaleChange={onLocaleChange}><Example /></LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
    expect(document.cookie).toBe('daoyuan.locale=en');
    expect(onLocaleChange).not.toHaveBeenCalled();
  });

  it('hydrates an explicit Chinese address in Chinese over an English preference', async () => {
    document.cookie = 'daoyuan.locale=en; Path=/';
    window.history.replaceState(null, '', '/zh/v54?name=Lin');
    const content = <LocaleProvider initialLocale="zh" localeAddress=""><Example /></LocaleProvider>;
    const container = document.createElement('div');
    container.innerHTML = renderToString(content);
    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    try {
      await act(() => {
        root = hydrateRoot(container, content, { onRecoverableError });
      });
      expect(within(container).getByRole('heading', { name: '账户' })).toBeTruthy();
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      await act(() => root?.unmount());
    }
  });

  it('keeps the explicit address until the chosen language renders, then requests one refresh', () => {
    window.history.replaceState(null, '', '/workshop/zh/packages/x?tab=readme');
    const onLocaleChange = vi.fn();
    render(
      <LocaleProvider initialLocale="zh" localeAddress="/workshop" onLocaleChange={onLocaleChange}>
        <Example />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(document.cookie).toBe('daoyuan.locale=en');
    expect(`${window.location.pathname}${window.location.search}`).toBe('/workshop/zh/packages/x?tab=readme');
    // The page stays in its rendered language until the refreshed render arrives.
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(onLocaleChange).toHaveBeenCalledExactlyOnceWith('en');
  });
});
