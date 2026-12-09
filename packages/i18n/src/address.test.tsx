// @vitest-environment jsdom

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { LocaleAddress } from '@daoyuan/i18n/address';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

vi.mock('next/navigation', () => ({ usePathname: () => window.location.pathname }));

const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;
/** Idle callbacks the test runs by hand: jsdom has none, and the browser's idle time is not a clock. */
let idle: IdleRequestCallback[] = [];
/** The document becomes idle: the address settles. */
const settle = () => act(() => {
  const due = idle;
  idle = [];
  for (const callback of due) callback({ didTimeout: false, timeRemaining: () => 50 });
});

async function renderAt(path: string, initialLocale: 'en' | 'zh', basePath: '' | '/workshop' = '', paused = false) {
  window.history.replaceState(null, '', path);
  const view = render(
    <LocaleProvider initialLocale={initialLocale} localeAddress={basePath}>
      <LocaleAddress basePath={basePath} locale={initialLocale} paused={paused} />
    </LocaleProvider>,
  );
  await settle();
  return view;
}

beforeEach(() => {
  idle = [];
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => idle.push(callback));
  vi.stubGlobal('cancelIdleCallback', (handle: number) => { idle.splice(handle - 1, 1, () => undefined); });
  setClientLocale('en');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

it.each([
  ['/v54/characters/Lin?tab=lore#bio', 'zh', '', '/zh/v54/characters/Lin?tab=lore#bio'],
  ['/', 'zh', '', '/zh'],
  ['/workshop/packages/x', 'zh', '/workshop', '/workshop/zh/packages/x'],
  ['/en/v54', 'en', '', '/v54'],
  ['/workshop/en', 'en', '/workshop', '/workshop'],
] as const)('shows %s rendered in %s at its locale address', async (path, locale, basePath, expected) => {
  document.cookie = `daoyuan.locale=${locale}; Path=/`;
  await renderAt(path, locale, basePath);
  expect(address()).toBe(expected);
});

it('adopts an explicit locale address as the preference only when none is saved', async () => {
  await renderAt('/zh/v54', 'zh');
  expect(document.cookie).toBe('daoyuan.locale=zh');
  expect(address()).toBe('/zh/v54');
});

it('keeps a saved preference when arriving at another locale address', async () => {
  document.cookie = 'daoyuan.locale=en; Path=/';
  await renderAt('/zh/v54', 'zh');
  expect(document.cookie).toBe('daoyuan.locale=en');
  expect(address()).toBe('/zh/v54');
});

it('leaves an embedded document at the address its host chose', async () => {
  vi.spyOn(window, 'parent', 'get').mockReturnValue({} as Window);
  await renderAt('/embed/v54/characters/Lin', 'zh');
  expect(address()).toBe('/embed/v54/characters/Lin');
  expect(document.cookie).toBe('');
});

it('leaves the address to another owner while paused and reconciles it afterwards', async () => {
  document.cookie = 'daoyuan.locale=zh; Path=/';
  const { rerender } = await renderAt('/modal/v54/characters/Lin', 'zh', '', true);
  expect(address()).toBe('/modal/v54/characters/Lin');

  window.history.replaceState(null, '', '/v54');
  rerender(
    <LocaleProvider initialLocale="zh" localeAddress="">
      <LocaleAddress locale="zh" paused={false} />
    </LocaleProvider>,
  );
  await settle();
  expect(address()).toBe('/zh/v54');
});

it('waits for the server render of a newly chosen locale before moving the address', async () => {
  document.cookie = 'daoyuan.locale=zh; Path=/';
  const { rerender } = await renderAt('/v54', 'en');
  expect(address()).toBe('/v54');

  rerender(
    <LocaleProvider initialLocale="zh" localeAddress="">
      <LocaleAddress locale="zh" />
    </LocaleProvider>,
  );
  await settle();
  expect(address()).toBe('/zh/v54');
});
