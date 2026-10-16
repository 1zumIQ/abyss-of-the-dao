// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOCALE_STORAGE_KEY, setClientLocale } from '@daoyuan/i18n/browser';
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
    </>
  );
}

beforeEach(() => {
  setClientLocale('en');
  window.localStorage.clear();
  document.documentElement.lang = 'en';
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setClientLocale('en');
  window.localStorage.clear();
});

describe('React locale delivery', () => {
  it.each([
    { source: 'saved choice', languages: ['en-US'], preference: '{"schemaVersion":1,"data":{"locale":"zh"}}' },
    { source: 'browser preference', languages: ['zh-TW'], preference: null },
  ])('renders English on the server, then applies the $source without hydration errors', async ({ languages, preference }) => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
    if (preference) window.localStorage.setItem(LOCALE_STORAGE_KEY, preference);
    const container = document.createElement('div');
    container.innerHTML = renderToString(<LocaleProvider><Example /></LocaleProvider>);
    expect(within(container).getByRole('heading', { name: 'Account' })).toBeTruthy();
    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    await act(() => {
      root = hydrateRoot(container, <LocaleProvider><Example /></LocaleProvider>, { onRecoverableError });
    });
    expect(within(container).getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe(preference);
    await act(() => root?.unmount());
  });

  it('updates visible copy and document language after an explicit selection', () => {
    render(<LocaleProvider><Example /></LocaleProvider>);
    expect(screen.getByRole('heading', { name: 'Account' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    expect(screen.getByRole('heading', { name: '账户' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh');
  });
});
