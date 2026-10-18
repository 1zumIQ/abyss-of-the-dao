// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APP_ENTRANCE_TIMEOUT_MS,
  APP_ENTRANCE_WINDOW_MS,
  AppEntranceBootstrap,
  AppEntranceHold,
  AppEntranceOverlay,
  useAppEntranceReadiness,
  type AppEntranceReadiness,
} from './app-entrance';

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

const LABEL = 'Loading Daoyuan Wiki';

/** App stylesheets select on this <html> attribute, so its values are a cross-package contract. */
function entranceState(): string | null {
  return document.documentElement.getAttribute('data-app-entrance');
}

function runBootstrap(): void {
  const { container, unmount } = render(<AppEntranceBootstrap />);
  const source = container.querySelector('script')?.textContent ?? '';
  unmount();
  // React never executes inline scripts it inserts; the browser parser does, before first paint.
  new Function(source)();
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
    <>
      <AppEntranceOverlay brand="Daoyuan" label={LABEL} stages={STAGES} />
      {reporters.map((reporter, index) => <Reporter key={index} {...reporter} />)}
      {Array.from({ length: holds }, (_, index) => <AppEntranceHold key={index} />)}
    </>
  );
}

async function flushEvaluation(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute('data-app-entrance');
  document.documentElement.removeAttribute('style');
});

describe('AppEntranceBootstrap', () => {
  it('starts on every top-level document load, with no session or route gating', () => {
    window.history.replaceState(null, '', '/v54/characters/example');
    runBootstrap();

    expect(entranceState()).toBe('pending');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('leaves embedded frames to their host', () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);

    runBootstrap();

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
    vi.spyOn(performance, 'getEntriesByName').mockImplementation(
      (name: string) => (name === loadedUrl ? [{ name } as PerformanceEntry] : []),
    );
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

  it('blocks scrolling behind the overlay without swallowing other keys', () => {
    runBootstrap();

    expect(dispatchWheel()).toBe(true);
    expect(dispatchKey('PageDown')).toBe(true);
    expect(dispatchKey(' ')).toBe(true);
    expect(dispatchKey('r')).toBe(false);
  });

  it('dismisses after the timeout, releases input and clears its state once the layout has entered', async () => {
    runBootstrap();

    vi.advanceTimersByTime(APP_ENTRANCE_TIMEOUT_MS - 1);
    expect(entranceState()).toBe('pending');

    vi.advanceTimersByTime(1);
    expect(entranceState()).toBe('dismissed');
    await flushEvaluation();
    expect(dispatchWheel()).toBe(false);

    vi.runOnlyPendingTimers();
    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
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

    vi.advanceTimersByTime(APP_ENTRANCE_WINDOW_MS);
    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
  });

  it('dismisses as soon as a reporter shows a failure, releasing input for its retry', async () => {
    runBootstrap();
    render(<Page reporters={[{ ready: true }, { ready: false, failed: true }]} />);
    await flushEvaluation();

    expect(entranceState()).toBe('dismissed');
    expect(dispatchWheel()).toBe(false);

    vi.advanceTimersByTime(APP_ENTRANCE_WINDOW_MS);
    expect(entranceState()).toBeNull();
    expect(document.documentElement.style.length).toBe(0);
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

  it('stays up while a loading placeholder holds the page, and enters once the last one is replaced', async () => {
    runBootstrap();
    const { rerender } = render(<Page holds={2} reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');

    rerender(<Page holds={1} reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('pending');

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

  it('counts each loading placeholder that leaves the document as a completed task', async () => {
    runBootstrap();
    const { rerender } = render(<Page holds={2} />);
    await flushEvaluation();
    const progressbar = screen.getByRole('progressbar', { name: LABEL });
    expect(progressbar.getAttribute('aria-valuenow')).toBe('33');

    rerender(<Page holds={1} />);
    await flushEvaluation();
    expect(progressbar.getAttribute('aria-valuenow')).toBe('67');
  });

  it('has no effect after the timeout or in documents that never started the sequence', async () => {
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBeNull();
    cleanup();

    runBootstrap();
    vi.advanceTimersByTime(APP_ENTRANCE_TIMEOUT_MS);
    render(<Page reporters={[{ ready: true }]} />);
    await flushEvaluation();
    expect(entranceState()).toBe('dismissed');
  });
});
