// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHostThemeObserver, resolveHostTheme } from './host-theme';

/**
 * Resolves once the mutations made so far have reached their observers: a
 * MutationObserver callback is a microtask queued by the mutation itself, so
 * a microtask queued after it runs later.
 */
function mutationsDelivered(): Promise<void> {
  return new Promise((resolve) => { queueMicrotask(resolve); });
}

describe('resolveHostTheme', () => {
  it('prefers an explicit data-theme attribute over the visual background', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    document.body.style.backgroundColor = 'rgb(18, 20, 15)';
    expect(resolveHostTheme(document)).toBe('light');
  });

  it('reads the visual background when no attribute is set', () => {
    document.documentElement.removeAttribute('data-theme');
    document.body.style.backgroundColor = 'rgb(18, 20, 15)';
    expect(resolveHostTheme(document)).toBe('dark');

    document.body.style.backgroundColor = 'rgb(244, 241, 232)';
    expect(resolveHostTheme(document)).toBe('light');
  });

  it('falls back to the document element when the body background is transparent', () => {
    document.documentElement.removeAttribute('data-theme');
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.documentElement.style.backgroundColor = 'rgb(18, 20, 15)';
    expect(resolveHostTheme(document)).toBe('dark');
  });

  it('falls back to the system preference when every background is transparent', () => {
    document.documentElement.removeAttribute('data-theme');
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.documentElement.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    expect(resolveHostTheme(document)).toBe('dark');
  });
});

describe('getHostThemeObserver', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.body.style.backgroundColor = 'rgb(18, 20, 15)';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.style.backgroundColor = '';
    document.documentElement.style.backgroundColor = '';
  });

  it('resolves lazily and caches the result across reads', () => {
    const observer = getHostThemeObserver(document);
    const computeStyleSpy = vi.spyOn(window, 'getComputedStyle');

    expect(observer.getTheme()).toBe('dark');
    expect(observer.getTheme()).toBe('dark');

    // An opaque body background requires one sampled element; the second read uses the cache.
    expect(computeStyleSpy).toHaveBeenCalledTimes(1);
  });

  it('recomputes and notifies subscribers when a themed attribute mutates', async () => {
    const observer = getHostThemeObserver(document);
    const listener = vi.fn();
    observer.subscribe(listener);

    expect(observer.getTheme()).toBe('dark');

    document.body.style.backgroundColor = 'rgb(244, 241, 232)';
    document.documentElement.setAttribute('data-theme', 'light');

    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith('light');
    });
    expect(observer.getTheme()).toBe('light');
  });

  it('does not notify when a mutation leaves the theme unchanged', async () => {
    const observer = getHostThemeObserver(document);
    const listener = vi.fn();
    observer.subscribe(listener);

    observer.getTheme();
    document.body.style.backgroundColor = 'rgb(17, 19, 14)';

    await mutationsDelivered();
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops notifying after the subscriber unsubscribes', async () => {
    const observer = getHostThemeObserver(document);
    const listener = vi.fn();
    const unsubscribe = observer.subscribe(listener);
    unsubscribe();

    document.documentElement.setAttribute('data-theme', 'light');

    await mutationsDelivered();
    expect(listener).not.toHaveBeenCalled();
  });
});
