// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { initializeDaoyuanApplauseWidget } from './index';
import { DEFAULT_APPLAUSE_APP_ORIGIN, installApplauseSurfaceRuntime } from '../runtime';

// Native iframe destruction is covered by the cross-zone browser suite.
// This holds parent installation to exercise the earlier bootstrap lifetime.
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it.each([false, true])('ends parent installation on disposal, including after restore: %s', async (restored) => {
  const timers = createVirtualTimers();
  document.body.innerHTML = '<script data-daoyuan-applause data-local-mode></script><iframe></iframe>';
  const parent = document.querySelector('iframe')!.contentWindow!;
  parent.document.body.innerHTML = '<main id="chat"></main>';
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
  const initialized = initializeDaoyuanApplauseWidget({
    versionPolicy: { defaultVersion: 'v52', normalizeVersion: (version) => version === 'v52' ? version : undefined },
    timers: timers.port,
  });
  timers.advance(20);
  if (restored) {
    window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  }
  window.dispatchEvent(new window.PageTransitionEvent('pagehide'));
  await expect(initialized).resolves.toBeUndefined();
  installApplauseSurfaceRuntime(parent, DEFAULT_APPLAUSE_APP_ORIGIN);
  timers.advance(4_000);
  expect(customElements.get('daoyuan-applause')).toBeUndefined();
  expect(timers.pending()).toBe(0);
});
