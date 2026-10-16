// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getClientLocale, setClientLocale, subscribeClientLocale } from '@daoyuan/i18n/browser';

beforeEach(() => {
  setClientLocale('en');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  vi.restoreAllMocks();
  setClientLocale('en');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

describe('browser locale preferences', () => {
  it.each([
    { languages: ['fr-FR', 'zh-TW', 'en-US'], language: 'en-US', locale: 'zh' },
    { languages: ['en-GB', 'zh-CN'], language: 'zh-CN', locale: 'en' },
    { languages: [], language: 'zh-SG', locale: 'zh' },
    { languages: ['fr-FR'], language: 'fr-FR', locale: 'en' },
  ])('detects $locale from browser preferences without saving a choice', ({ languages, language, locale }) => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(language);

    expect(getClientLocale()).toBe(locale);
    expect(document.cookie).toBe('');
  });

  it('uses the request locale before browser preferences without saving a choice', () => {
    expect(getClientLocale('zh')).toBe('zh');
    expect(document.cookie).toBe('');
  });

  it('prioritizes a valid saved cookie and ignores an unsupported locale', () => {
    document.cookie = 'daoyuan.locale=zh; Path=/';
    expect(getClientLocale('en')).toBe('zh');

    document.cookie = 'daoyuan.locale=fr; Path=/';
    expect(getClientLocale('en')).toBe('en');
    expect(document.cookie).toBe('daoyuan.locale=fr');
  });

  it('persists an explicit choice and notifies this page until unsubscribe', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeClientLocale(listener);
    try {
      expect(setClientLocale('zh')).toBe(true);
      expect(getClientLocale()).toBe('zh');
      expect(document.cookie).toBe('daoyuan.locale=zh');
      expect(listener).toHaveBeenCalledOnce();

      unsubscribe();
      setClientLocale('en');
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });

  it('reports failed persistence while preserving a page-only choice over a stale cookie', () => {
    document.cookie = 'daoyuan.locale=en; Path=/';
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});

    expect(setClientLocale('zh')).toBe(false);
    expect(getClientLocale('en')).toBe('zh');
    expect(document.cookie).toBe('daoyuan.locale=en');
  });

  it('allows detection and selection when cookie access throws', () => {
    vi.spyOn(document, 'cookie', 'get').mockImplementation(() => {
      throw new DOMException('Cookies are unavailable', 'SecurityError');
    });
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new DOMException('Cookies are unavailable', 'SecurityError');
    });

    expect(getClientLocale('zh')).toBe('zh');
    expect(setClientLocale('zh')).toBe(false);
    expect(getClientLocale('en')).toBe('zh');
  });
});
