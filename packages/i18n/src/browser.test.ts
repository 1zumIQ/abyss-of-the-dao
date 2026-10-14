// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getClientLocale, LOCALE_STORAGE_KEY, setClientLocale, subscribeClientLocale } from '@daoyuan/i18n/browser';

beforeEach(() => {
  setClientLocale('en');
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  setClientLocale('en');
  window.localStorage.clear();
});

describe('explicit locale preferences', () => {
  it('keeps English as the default regardless of browser language', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN');
    expect(getClientLocale()).toBe('en');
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

  it('observes another tab changing or clearing the preference', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeClientLocale(listener);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '{"schemaVersion":1,"data":{"locale":"zh"}}');
    window.dispatchEvent(new StorageEvent('storage', { key: LOCALE_STORAGE_KEY }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getClientLocale()).toBe('zh');
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getClientLocale()).toBe('en');
    unsubscribe();
  });

  it('keeps language selection usable when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is unavailable', 'SecurityError');
    });
    setClientLocale('zh');
    expect(getClientLocale()).toBe('zh');
  });
});
