// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import type { TimerHandle } from '@daoyuan/effect-kit/timer-port';
import { runnerTimers } from '@daoyuan/effect-kit/timers';

import {
  APP_ENTRANCE_TIMEOUT_MS,
  APP_ENTRANCE_WINDOW_MS,
  AppEntranceBootstrap,
  AppEntranceHold,
  AppEntranceOverlay,
  AppEntranceStyles,
  AppEntranceStylesBootstrap,
  useAppEntranceReadiness,
  type AppEntranceReadiness,
} from './app-entrance';

// Unit tests execute the parser bootstrap; production browser tests cover Next's head placement.
vi.mock('next/script', () => ({
  default: ({ dangerouslySetInnerHTML }: { dangerouslySetInnerHTML: { __html: string } }) => (
    <script dangerouslySetInnerHTML={dangerouslySetInnerHTML} />
  ),
}));

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

const LABEL = 'Loading Daoyuan Wiki';

/** App stylesheets select on this <html> attribute, so its values are a cross-package contract. */
function entranceState(): string | null {
  return document.documentElement.getAttribute('data-app-entrance');
}

/** One virtual clock per test moves the overlay's timers and the parser bootstrap's alike. */
const clock = installEffectTestClock();

/**
 * The page as the bootstrap sees it: the real window, with its timers on the
 * test's virtual clock. The bootstrap is inline script text that runs before
 * any bundle, so it reads the window's own timers and takes no port.
 */
function pageWindow(): Window {
  const timers = runnerTimers(clock.runner());
  const intervals = new Map<number, TimerHandle>();
  let nextInterval = 1;
  const pageTimers: Partial<Record<PropertyKey, unknown>> = {
    setTimeout: (callback: () => void, delayMs = 0) => timers.setTimeout(callback, delayMs),
    clearTimeout: (handle: TimerHandle) => { timers.clearTimeout(handle); },
    setInterval: (callback: () => void, delayMs = 0) => {
      const id = nextInterval++;
      const schedule = () => {
        intervals.set(id, timers.setTimeout(() => { schedule(); callback(); }, delayMs));
      };
      schedule();
      return id;
    },
    clearInterval: (id: number) => {
      const handle = intervals.get(id);
      if (handle !== undefined) timers.clearTimeout(handle);
      intervals.delete(id);
    },
  };
  return new Proxy(window, {
    get(target, property) {
      if (property in pageTimers) return pageTimers[property];
      const value: unknown = Reflect.get(target, property);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

function runBootstrap(component = <AppEntranceBootstrap />): void {
  // The script arrives in server markup; the browser parser executes it before first paint.
  const markup = document.createElement('template');
  markup.innerHTML = renderToStaticMarkup(component);
  const source = markup.content.querySelector('script')?.textContent ?? '';
  new Function('window', source)(pageWindow());
}

function appendStylesheet(media?: string, disabled = false): HTMLLinkElement {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `/assets/entrance-test-${document.head.querySelectorAll('link').length}.css`;
  if (media !== undefined) link.media = media;
  link.disabled = disabled;
  link.dataset.appEntranceTest = '';
  document.head.append(link);
  return link;
}

function dispatchWheel(): boolean {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

function dispatchKey(key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

function Reporter(props: AppEntranceReadiness) {
  useAppEntranceReadiness(props);
  return null;
}

function Page({ holds = 0, reporters = [] }: Readonly<{
  holds?: number;
  reporters?: readonly AppEntranceReadiness[];
}>) {
  return (
    <clock.Provider>
      <AppEntranceOverlay brand="Daoyuan" label={LABEL} stages={STAGES} />
      {reporters.map((reporter, index) => <Reporter key={index} {...reporter} />)}
      {Array.from({ length: holds }, (_, index) => <AppEntranceHold key={index} />)}
    </clock.Provider>
  );
}

async function flushEvaluation(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.dispatchEvent(new Event('readystatechange'));
  document.head.querySelectorAll('link[data-app-entrance-test]').forEach(link => link.remove());
  window.sessionStorage.clear();
  document.documentElement.removeAttribute('data-app-entrance');
  document.documentElement.removeAttribute('style');
});

describe('AppEntranceBootstrap', () => {
  it('starts on any top-level route and blocks scrolling without swallowing other keys', () => {
    window.history.replaceState(null, '', '/v54/characters/example');
    runBootstrap();

    expect(entranceState()).toBe('pending');
    expect(window.sessionStorage.length).toBe(0);
    expect(dispatchWheel()).toBe(true);
    expect(dispatchKey('PageDown')).toBe(true);
    expect(dispatchKey(' ')).toBe(true);
    expect(dispatchKey('r')).toBe(false);
  });

  it('leaves embedded frames to their host', async () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    runBootstrap(<AppEntranceStylesBootstrap />);
    const stylesheet = appendStylesheet();
    runBootstrap();
    await flushEvaluation();

    expect(stylesheet.media).toBe('');
    expect(entranceState()).toBeNull();
    expect(dispatchWheel()).toBe(false);
  });

  it('measures loaded script resources before React starts, with hydration and content still to come', () => {
    const loadedUrl = new URL('/assets/runtime.js', window.location.href).href;
    const pendingUrl = new URL('/assets/page.js', window.location.href).href;
    document.head.insertAdjacentHTML(
      'beforeend',
      `<link rel="modulepreload" href="${loadedUrl}"><link rel="modulepreload" href="${pendingUrl}">`,
    );
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ name: loadedUrl } as PerformanceEntry]);
    // The server-rendered overlay, before any React code has run.
    document.body.insertAdjacentHTML(
      'beforeend',
      renderToStaticMarkup(<AppEntranceOverlay brand="Daoyuan" label={LABEL} stages={STAGES} />),
    );

    try {
      runBootstrap();

      // One of two resources, plus the startup and content stages: 1 of 4 tasks.
      expect(screen.getByRole('progressbar', { name: LABEL }).getAttribute('aria-valuenow')).toBe('25');
    } finally {
      document.head.querySelectorAll('link[rel="modulepreload"]').forEach((link) => link.remove());
      document.body.replaceChildren();
    }
  });

  it('dismisses after the timeout, releases input and clears its state once the layout has entered', async () => {
    runBootstrap();

    await clock.advance(APP_ENTRANCE_TIMEOUT_MS - 1);
    expect(entranceState()).toBe('pending');

    await clock.advance(1);
    expect(entranceState()).toBe('dismissed');
    await flushEvaluation();
    expect(dispatchWheel()).toBe(false);

    await clock.advance(APP_ENTRANCE_WINDOW_MS);
    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
  });
});

describe('AppEntranceStylesBootstrap', () => {
  beforeEach(() => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      runnerTimers(clock.runner()).setTimeout(() => { callback(performance.now()); }, 16);
      return 0;
    });
  });

  it('keeps failed content covered until its stylesheet settles', async () => {
    runBootstrap(<AppEntranceStylesBootstrap />);
    const stylesheet = appendStylesheet();
    await flushEvaluation();
    runBootstrap();
    render(<Page holds={1} reporters={[{ ready: false, failed: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');
    expect(dispatchWheel()).toBe(true);

    stylesheet.dispatchEvent(new Event('error'));
    expect(stylesheet.hasAttribute('media')).toBe(false);
    await clock.advance(32);
    await flushEvaluation();
    expect(entranceState()).toBe('dismissed');
    expect(dispatchWheel()).toBe(false);
  });

  it('leaves print and disabled stylesheets unchanged and stops observing after document parsing', async () => {
    runBootstrap(<AppEntranceStylesBootstrap />);
    const print = appendStylesheet('print');
    const disabled = appendStylesheet(undefined, true);
    await flushEvaluation();
    expect(print.media).toBe('print');
    expect(disabled.media).toBe('');

    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    document.dispatchEvent(new Event('readystatechange'));
    const navigationStyle = appendStylesheet();
    await flushEvaluation();
    expect(navigationStyle.media).toBe('');
  });
});

describe('useAppEntranceReadiness', () => {
  it('enters the layout only when every reporter on the page is ready', async () => {
    runBootstrap();
    const { rerender } = render(<Page reporters={[{ ready: true }, { ready: false }]} />);
    await flushEvaluation();

    expect(entranceState()).toBe('pending');
    // Hydration and one of two reporters are complete.
    expect(screen.getByRole('progressbar', { name: LABEL }).getAttribute('aria-valuenow')).toBe('67');

    rerender(<Page reporters={[{ ready: true }, { ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('entering');
    expect(dispatchWheel()).toBe(false);

    await clock.advance(APP_ENTRANCE_WINDOW_MS);
    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
  });

  it('clears the entered state after its window even when the layout remounts within it', async () => {
    runBootstrap();
    const { unmount } = render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('entering');

    unmount();
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    await clock.advance(APP_ENTRANCE_WINDOW_MS);

    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
  });

  it('waits for the web fonts the laid-out text is loading before it enters', async () => {
    let fontsLoaded = () => {};
    const fonts = {
      status: 'loading',
      ready: new Promise<void>((resolve) => {
        fontsLoaded = resolve;
      }),
    };
    // jsdom has no FontFaceSet.
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    runBootstrap();
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');

    fonts.status = 'loaded';
    fontsLoaded();
    await flushEvaluation();
    expect(entranceState()).toBe('entering');
    Reflect.deleteProperty(document, 'fonts');
  });

  it('dismisses as soon as a reporter shows a failure, releasing input for its retry', async () => {
    runBootstrap();
    render(<Page reporters={[{ ready: true }, { ready: false, failed: true }]} />);
    await flushEvaluation();

    expect(entranceState()).toBe('dismissed');
    expect(dispatchWheel()).toBe(false);
  });

  it('waits until the app has hydrated, even when no component reports', async () => {
    runBootstrap();
    render(<Reporter ready />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');

    render(<Page />);
    await flushEvaluation();
    expect(entranceState()).toBe('entering');
  });

  it('counts replaced placeholders as completed tasks and enters once the last one is replaced', async () => {
    runBootstrap();
    const { rerender } = render(<Page holds={2} reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');
    const progressbar = screen.getByRole('progressbar', { name: LABEL });
    // Hydration and the ready reporter are two of four tasks.
    expect(progressbar.getAttribute('aria-valuenow')).toBe('50');

    rerender(<Page holds={1} reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');
    expect(progressbar.getAttribute('aria-valuenow')).toBe('75');

    rerender(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('entering');
  });

  it('enters when streamed content replaces a server-rendered placeholder without any reporter changing', async () => {
    runBootstrap();
    const placeholder = document.createElement('div');
    // Server-rendered fallback markup that React has not hydrated yet.
    placeholder.innerHTML = renderToStaticMarkup(<AppEntranceHold />);
    document.body.append(placeholder);
    render(<Page />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');

    placeholder.remove();
    await flushEvaluation();
    expect(entranceState()).toBe('entering');
  });

  it('counts completed tasks: hydration, each reporter by its measured fraction, and never moves backwards', async () => {
    runBootstrap();
    const { rerender } = render(<Page reporters={[{ ready: false, progress: 0.5 }, { ready: true }]} />);
    await flushEvaluation();

    // Hydration, the ready reporter and half of the measured one: 2.5 of 3 tasks.
    const progressbar = screen.getByRole('progressbar', { name: LABEL });
    expect(progressbar.getAttribute('aria-valuenow')).toBe('83');

    rerender(<Page reporters={[{ ready: false, progress: 0.5 }, { ready: false }]} />);
    await flushEvaluation();
    expect(progressbar.getAttribute('aria-valuenow')).toBe('83');

    rerender(<Page reporters={[{ ready: true }, { ready: true }]} />);
    await flushEvaluation();
    expect(progressbar.getAttribute('aria-valuenow')).toBe('100');
  });

  it('gives a framed row no separate schedule: its stylesheet reads the card wave timing', async () => {
    // A row's painted border and its marker are decoration outside the cards. If they got their own durations they
    // would drift from the cards they wrap and pop in ahead of them, so app-entrance.css must read the card
    // properties. Asserting the shared properties exist pins the contract the stylesheet depends on.
    runBootstrap();

    for (const property of ['--app-entrance-card-delay', '--app-entrance-card', '--app-entrance-card-stagger']) {
      expect(document.documentElement.style.getPropertyValue(property), property).toMatch(/^[\d.]+m?s?$/u);
    }
  });

  it('has no effect after the timeout or in documents that never started the sequence', async () => {
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBeNull();
    cleanup();

    runBootstrap();
    await clock.advance(APP_ENTRANCE_TIMEOUT_MS);
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('dismissed');
  });
});

describe('AppEntranceStyles', () => {
  it('keeps the server\'s styles when a browser without them hydrates', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_APP_ENTRANCE_CSS', '.c-entrance{color:red}');
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<AppEntranceStyles />);
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_APP_ENTRANCE_CSS', undefined);

    render(<AppEntranceStyles />, { container: document.body.appendChild(container), hydrate: true });

    expect(container.querySelector('style')).toHaveTextContent('.c-entrance{color:red}');
    expect(errors).not.toHaveBeenCalled();
  });
});
