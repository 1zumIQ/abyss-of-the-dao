// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getClientLocale, LOCALE_STORAGE_KEY, setClientLocale, subscribeClientLocale } from '@daoyuan/i18n/browser';

beforeEach(() => {
  setClientLocale('en');
  window.localStorage.clear();
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  vi.restoreAllMocks();
  setClientLocale('en');
  window.localStorage.clear();
});

describe('browser locale preferences', () => {
  it.each([
    { languages: ['zh-CN'], locale: 'zh' },
    { languages: ['zh-TW'], locale: 'zh' },
    { languages: ['ZH-HK'], locale: 'zh' },
    { languages: ['en-GB'], locale: 'en' },
    { languages: ['fr-FR', 'zh-TW', 'en-US'], locale: 'zh' },
    { languages: ['fr-FR', 'en-US', 'zh-CN'], locale: 'en' },
    { languages: ['fr-FR'], locale: 'en' },
  ])('defaults to $locale for browser preferences $languages without saving a selection', ({ languages, locale }) => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
    expect(getClientLocale()).toBe(locale);
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('uses the primary browser language when the preference list is empty', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([]);
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-SG');
    expect(getClientLocale()).toBe('zh');
  });

  it('prioritizes the saved selection over the browser language', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN']);
    setClientLocale('en');
    expect(getClientLocale()).toBe('en');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
    setClientLocale('zh');
    expect(getClientLocale()).toBe('zh');
  });

  it('persists the selection in a versioned envelope and notifies this page', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeClientLocale(listener);
    setClientLocale('zh');
    expect(getClientLocale()).toBe('zh');
    expect(JSON.parse(window.localStorage.getItem(LOCALE_STORAGE_KEY)!)).toEqual({
      schemaVersion: 1,
      data: { locale: 'zh' },
    });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setClientLocale('en');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('accepts frozen v1 bytes and rejects malformed, unsupported, or future preferences', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '{"schemaVersion":1,"data":{"locale":"zh"}}');
    expect(getClientLocale()).toBe('zh');
    for (const raw of [
      'zh',
      '{"schemaVersion":2,"data":{"locale":"zh"}}',
      '{"schemaVersion":1,"data":{"locale":"fr"}}',
      '{"schemaVersion":1,"locale":"zh"}',
    ]) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, raw);
      expect(getClientLocale()).toBe('en');
    }
  });

  it('uses browser language for an invalid preference without rewriting its bytes', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN']);
    const raw = '{"schemaVersion":2,"data":{"locale":"en"}}';
    window.localStorage.setItem(LOCALE_STORAGE_KEY, raw);
    expect(getClientLocale()).toBe('zh');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe(raw);
  });

  it('observes another tab changing or clearing the preference', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN']);
    const listener = vi.fn();
    const unsubscribe = subscribeClientLocale(listener);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '{"schemaVersion":1,"data":{"locale":"en"}}');
    window.dispatchEvent(new StorageEvent('storage', { key: LOCALE_STORAGE_KEY }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getClientLocale()).toBe('en');
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getClientLocale()).toBe('zh');
    unsubscribe();
  });

  it('keeps language selection usable when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    });
    setClientLocale('zh');
    expect(getClientLocale()).toBe('zh');
  });

  it('uses the browser language when storage cannot be read', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-TW']);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    });
    expect(getClientLocale()).toBe('zh');
  });
});
