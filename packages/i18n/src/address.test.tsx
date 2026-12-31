// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { LocaleAddress, RouteLocaleProvider } from '@daoyuan/i18n/address';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { useLocale } from '@daoyuan/i18n/react';

/** The route the router shows: the params of its render, and the refresh a page can ask for. */
const route = vi.hoisted(() => ({ locale: 'en', refresh: vi.fn() }));

vi.mock('next/navigation', () => ({
  useParams: () => ({ locale: route.locale }),
  usePathname: () => window.location.pathname,
  useRouter: () => ({ refresh: route.refresh }),
}));

const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** Idle callbacks the test runs by hand: jsdom has none, and the browser's idle time is not a clock. */
let idle = new Map<number, IdleRequestCallback>();
let nextIdleHandle = 1;
/** The fallback's clock where the browser has no idle callback, as in Safari. */
let clock: TestRunner = makeTestRunner();

type Path = 'idle callback' | 'timer fallback';
let path: Path = 'idle callback';

/** The document becomes idle: the address settles, on whichever path the browser offers. */
const settle = () => act(async () => {
  if (path === 'timer fallback') {
    await clock.advance(1);
    return;
  }
  const due = [...idle.values()];
  idle = new Map();
  for (const callback of due) callback({ didTimeout: false, timeRemaining: () => 50 });
});

/** The address of a route rendered in `locale`. */
function Address({ locale, ...props }: Readonly<{ basePath?: '' | '/workshop'; locale: 'en' | 'zh'; paused?: boolean }>) {
  route.locale = locale;
  return <LocaleAddress {...props} runner={clock.runner} />;
}

async function renderAt(pathname: string, initialLocale: 'en' | 'zh', basePath: '' | '/workshop' = '', paused = false) {
  window.history.replaceState(null, '', pathname);
  const view = render(<Address basePath={basePath} locale={initialLocale} paused={paused} />);
  await settle();
  return view;
}

afterEach(async () => {
  cleanup();
  await clock.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

describe.each<Path>(['idle callback', 'timer fallback'])('with the %s', (current) => {
  beforeEach(() => {
    path = current;
    idle = new Map();
    clock = makeTestRunner();
    if (current === 'idle callback') {
      vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
        const handle = nextIdleHandle++;
        idle.set(handle, callback);
        return handle;
      });
      vi.stubGlobal('cancelIdleCallback', (handle: number) => { idle.delete(handle); });
    } else {
      vi.stubGlobal('requestIdleCallback', undefined);
      vi.stubGlobal('cancelIdleCallback', undefined);
    }
    setClientLocale('en');
    document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  });

  it('waits for idle and moves the address without losing entry state', async () => {
    document.cookie = 'daoyuan.locale=zh; Path=/';
    window.history.replaceState({ page: 3 }, '', '/v54');
    render(<Address locale="zh" />);
    expect(address()).toBe('/v54');
    await settle();
    expect(address()).toBe('/zh/v54');
    expect(window.history.state).toEqual({ page: 3 });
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

  it('adopts an explicit locale address as the preference before the document settles', async () => {
    window.history.replaceState(null, '', '/zh/v54');
    render(<Address locale="zh" />);
    expect(document.cookie).toBe('daoyuan.locale=zh');
    await settle();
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
      <Address locale="zh" paused={false} />,
    );
    await settle();
    expect(address()).toBe('/zh/v54');
  });

  it('waits for the server render of a newly chosen locale before moving the address', async () => {
    document.cookie = 'daoyuan.locale=zh; Path=/';
    const { rerender } = await renderAt('/v54', 'en');
    expect(address()).toBe('/v54');

    rerender(
      <Address locale="zh" />,
    );
    await settle();
    expect(address()).toBe('/zh/v54');
  });
});

describe('the language of a localized route', () => {
  beforeEach(() => {
    clock = makeTestRunner();
    route.refresh.mockReset();
    document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  });

  function Page() {
    const { locale, localizeHref, setLocale } = useLocale();
    return (
      <>
        <a href={localizeHref('/v54/lore')}>{locale}</a>
        <button onClick={() => setLocale('en')}>English</button>
      </>
    );
  }

  /** The router keeps the layout, and so its `initialLocale`, while the route below it changes. */
  const page = (rendered: string) => {
    route.locale = rendered;
    return <RouteLocaleProvider initialLocale="zh"><Page /></RouteLocaleProvider>;
  };

  it('is the one its last navigation rendered, whatever the kept layout rendered', () => {
    const { rerender } = render(page('zh'));
    expect(screen.getByRole('link', { name: 'zh' }).getAttribute('href')).toBe('/zh/v54/lore');

    rerender(page('en'));
    expect(screen.getByRole('link', { name: 'en' }).getAttribute('href')).toBe('/v54/lore');
  });

  it('stays while a loading shell matches an address that names no locale', () => {
    render(page('modal'));
    expect(screen.getByRole('link', { name: 'zh' })).toBeTruthy();
  });

  it('changes at once with a choice, which asks for one new render', () => {
    render(page('zh'));
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('link', { name: 'en' }).getAttribute('href')).toBe('/v54/lore');
    expect(route.refresh).toHaveBeenCalledOnce();
  });
});
