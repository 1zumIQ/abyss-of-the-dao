import { describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../client/client-store';
import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  applausePostRequestCodec,
  applausePostResponseCodec,
} from '@daoyuan/catalog/applause/protocol';
import { formatFullApplauseCount } from '../client/display';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import {
  ApplauseButton, ApplauseControl, type ApplauseTriggerRenderState, } from './ApplauseButton';
import { ApplauseProvider } from '../client/ApplauseProvider';
import { ToastProvider, useToast } from '@/shared/ui';
import type { ApplauseGestureController } from './useApplauseLongPress';

/** Pending forever so accidental ranking reads (if any) do not flip character readState. */
function pendingFetch(): typeof fetch {
  return vi.fn(() => new Promise<Response>(() => undefined)) as unknown as typeof fetch;
}

function authenticatedStore(env: ApplauseClientEnvironment): ApplauseStore {
  const store = new ApplauseStore(env, PUBLISHED_VERSION_KEYS);
  store.bindAuthSession('test_auth_session_key_1234');
  return store;
}

function createIdleStore(): ApplauseStore {
  const env: ApplauseClientEnvironment = {
    fetch: pendingFetch(),
    wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
    monoNow: () => 0,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
  return authenticatedStore(env);
}

const QUOTA_PATH = '/api/v1/characters/applause/quota';

function isQuotaRequest(input: RequestInfo | URL): boolean {
  return String(input).startsWith(QUOTA_PATH);
}

function quotaResponse(
  accountRemaining: number,
  characterRemaining = 80,
  characterId = 2,
): Response {
  return new Response(null, {
    status: 204,
    headers: {
      Date: 'Fri, 10 Jul 2026 12:00:00 GMT',
      RateLimit: [
        `"applause-day";r=${accountRemaining};t=14400`,
        `"applause-character-day";id=${characterId};r=${characterRemaining};t=14400`,
      ].join(', '),
    },
  });
}

function applausePostResponse(
  init: RequestInit | undefined,
  accountRemaining: number,
  characterRemaining = 80,
): Response {
  const increments = applausePostRequestCodec.decode(
    JSON.parse(String(init?.body)) as unknown,
  ).data.increments;
  const week = increments.reduce((sum, increment) => sum + increment.delta, 0);
  return new Response(JSON.stringify(applausePostResponseCodec.encode({
    appliedAt: '2026-07-10T12:00:00.000Z',
    timezone: 'Asia/Shanghai',
    periods: getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z')),
    applied: increments.map((increment) => ({
      ...increment,
      counts: { day: week, week, month: week, year: week, total: week },
    })),
  })), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      Date: 'Fri, 10 Jul 2026 12:00:00 GMT',
      RateLimit: [
        `"applause-day";r=${accountRemaining};t=14400`,
        ...increments.map(({ characterId }) => (
          `"applause-character-day";id=${characterId};r=${characterRemaining};t=14400`
        )),
      ].join(', '),
    },
  });
}

function createGestureStore(fetchMock: Mock): ApplauseStore {
  return authenticatedStore({
    fetch: fetchMock as unknown as typeof fetch,
    wallNow: Date.now,
    monoNow: Date.now,
    setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
    clearTimeout: (timer) => clearTimeout(timer),
  });
}

function ToggleMount({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setMounted((value) => !value)}>
        toggle
      </button>
      {mounted ? children : null}
    </>
  );
}

function ToastBoundApplauseProvider({
  children,
  store,
}: {
  children: ReactNode;
  store: ApplauseStore;
}) {
  const { showToast } = useToast();
  return (
    <ApplauseProvider
      store={store}
      enableLifecycle={false}
      onNotice={(message) => showToast(message)}
    >
      {children}
    </ApplauseProvider>
  );
}

function createTimedWeeklyStore(): {
  store: ApplauseStore;
  fetchMock: Mock;
  advance: (ms: number) => void;
} {
  let mono = 0;
  const wallStart = Date.parse('2026-07-10T12:00:00.000Z');
  const fetchMock = vi.fn(async () => {
    const asOf = new Date(wallStart + mono).toISOString();
    const weekId = getBeijingPeriods(new Date(asOf)).week;
    return new Response(JSON.stringify({
      schemaVersion: 1,
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: weekId },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
        characterId: character.characterId,
        week: index === 0 ? 10 : 0,
      })),
      featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
        version,
        {
          state: 'ready',
          source: 'current',
          weekId,
          characters: [{
            characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
            week: 10,
          }],
        },
      ])),
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const env: ApplauseClientEnvironment = {
    fetch: fetchMock as unknown as typeof fetch,
    wallNow: () => wallStart + mono,
    monoNow: () => mono,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
  return {
    store: authenticatedStore(env),
    fetchMock,
    advance: (ms: number) => {
      mono += ms;
    },
  };
}

function weeklyFetchCount(fetchMock: Mock): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/rankings/weekly')).length;
}

describe('ApplauseButton', () => {
  it('keeps the feedback total in full exact formatting', () => {
    expect(formatFullApplauseCount(120_000_000)).toBe('120,000,000');
    expect(formatFullApplauseCount(Number.MAX_SAFE_INTEGER)).toBe('9,007,199,254,740,991');
  });

  it('renders an icon-only button, increments immediately, and opens compact feedback', async () => {
    const parentClick = vi.fn();
    const store = createIdleStore();
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <div onClick={parentClick}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} size="compact" />
        </div>
      </ApplauseProvider>,
    );
    const button = screen.getByRole('button', { name: '为 林若悠 点赞' });
    expect(button).toHaveClass('c-character-action-button', 'c-character-action-button--compact');
    expect(button.textContent).toBe('');
    expect(button.querySelector('.lucide-heart')).toBeInTheDocument();
    expect(button.querySelector('.lucide-heart-plus')).not.toBeInTheDocument();

    fireEvent.click(button);

    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });
    const feedback = document.querySelector('[data-applause-count-popover-open="true"]');
    expect(feedback).toHaveAttribute('data-current-value', '+1');
    expect(feedback?.querySelector('.lucide-heart')).toHaveAttribute('fill', 'currentColor');
    expect(feedback?.querySelector('[data-direction="up"]')).toBeInTheDocument();
    expect(feedback?.querySelector('.c-applause-count-popover__heart')).toHaveAttribute('data-pulse', 'true');
    const badge = feedback?.querySelector('.c-applause-count-popover__badge');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveAttribute('data-pulse', 'true');
    expect(badge?.querySelector('.c-applause-rank-badge')).toBeInTheDocument();
    expect(feedback?.querySelector('.c-applause-count-popover__divider')).toBeInTheDocument();
    const quotaRing = feedback?.querySelector('.c-applause-quota-ring');
    expect(quotaRing).toHaveAttribute('data-state', 'unknown');
    expect(quotaRing).toHaveAttribute('data-account-remaining', '200');
    expect(quotaRing).toHaveAttribute('data-character-remaining', '80');
    expect(quotaRing).toHaveAttribute('data-remaining', '80');
    expect(quotaRing?.querySelector('.c-applause-quota-ring__number')).toHaveTextContent('80');
    expect(quotaRing?.querySelectorAll('circle')).toHaveLength(4);
    expect(feedback?.querySelectorAll('button')).toHaveLength(0);
    expect(button.textContent).toBe('');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(parentClick).not.toHaveBeenCalled();

    // Settle the debounced feedback announcement inside act instead of in the
    // gap after the test ends.
    await flushPendingUpdates(400);
  });

  it('keeps an exhausted character inspectable without incrementing or auto-closing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (isQuotaRequest(input)) return quotaResponse(150, 0);
        if (init?.method === 'POST') throw new Error('Exhausted quota must not post');
        return new Promise<Response>(() => undefined);
      });
      const store = createGestureStore(fetchMock);
      await store.prefetchQuota(2);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });
      expect(button).not.toBeDisabled();
      expect(button).not.toHaveAttribute('aria-disabled');

      fireEvent.click(button);

      const feedback = document.querySelector('[data-applause-count-popover-open="true"]');
      expect(feedback).toBeInTheDocument();
      expect(feedback?.querySelector('.c-applause-quota-ring')).toHaveAttribute(
        'data-limiting-dimension',
        'character',
      );
      expect(feedback?.querySelector('.c-applause-quota-ring__number')).toHaveTextContent('0');
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);

      act(() => vi.advanceTimersByTime(2_000));
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });
      act(() => vi.advanceTimersByTime(100));
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reuses the main feedback state machine for a visually empty trigger', async () => {
    const onAction = vi.fn();
    const onFeedbackPresentationChange = vi.fn();
    const onStateChange = vi.fn();
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <ApplauseControl
          character={{ id: 2, name: '林若悠' }}
          onAction={onAction}
          onFeedbackPresentationChange={onFeedbackPresentationChange}
          onStateChange={onStateChange}
          renderTrigger={({
            handlers,
            label,
            triggerRef,
          }: ApplauseTriggerRenderState) => (
            <button
              ref={triggerRef}
              type="button"
              className="c-applause-embed__trigger"
              aria-label={label}
              {...handlers}
            />
          )}
        />
      </ApplauseProvider>,
    );
    const button = screen.getByRole('button', { name: '为 林若悠 点赞' });
    expect(button).toHaveClass('c-applause-embed__trigger');
    expect(button).toBeEmptyDOMElement();

    fireEvent.click(button);

    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toBeInTheDocument();
    });
    expect(onAction).toHaveBeenCalledWith(1, false);
    expect(onFeedbackPresentationChange).toHaveBeenLastCalledWith(expect.objectContaining({
      currentText: '+1',
      open: true,
    }));
    expect(onStateChange).toHaveBeenLastCalledWith(expect.objectContaining({
      busy: false,
      disabled: false,
      holdState: 'idle',
    }));
  });

  it('honors elapsed time when an embed controller starts a queued long press', async () => {
    const onAction = vi.fn();
    let controller: ApplauseGestureController | null = null;
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <ApplauseControl
          character={{ id: 2, name: '林若悠' }}
          onAction={onAction}
          onGestureControllerChange={(nextController) => {
            controller = nextController;
          }}
          renderTrigger={({ triggerRef }: ApplauseTriggerRenderState) => (
            <button ref={triggerRef} type="button" aria-label="queued applause" />
          )}
        />
      </ApplauseProvider>,
    );
    await waitFor(() => expect(controller).not.toBeNull());

    act(() => controller?.startPointer({
      clientX: 0,
      clientY: 0,
      elapsedMs: 450,
      pointerId: 1,
      pointerType: 'touch',
    }));

    expect(onAction).toHaveBeenCalledWith(1, true);
    act(() => controller?.endPointer(1));
  });

  it('keeps a pointer short press at exactly one increment and suppresses its trailing click', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const fetchMock = vi.fn(async (
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => quotaResponse(200));
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 1,
        pointerType: 'mouse',
      });
      await act(async () => Promise.resolve());
      expect(fetchMock.mock.calls.filter(([input]) => isQuotaRequest(input))).toHaveLength(1);

      act(() => vi.advanceTimersByTime(399));
      fireEvent.pointerUp(button, { pointerId: 1, pointerType: 'mouse' });
      fireEvent.click(button);

      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels the arming gesture after pointer movement without creating an increment', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const fetchMock = vi.fn(async (
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => quotaResponse(200));
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        clientX: 0,
        clientY: 0,
        isPrimary: true,
        pointerId: 3,
        pointerType: 'touch',
      });
      fireEvent.pointerMove(button, {
        clientX: 24,
        clientY: 0,
        pointerId: 3,
        pointerType: 'touch',
      });
      act(() => vi.advanceTimersByTime(500));
      fireEvent.pointerUp(button, { pointerId: 3, pointerType: 'touch' });
      fireEvent.click(button);

      expect(button).toHaveAttribute('data-hold-state', 'idle');
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeNull();
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still cancels a touch gesture that leaves before pointerup', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const store = createGestureStore(vi.fn(async () => quotaResponse(200)));
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 4,
        pointerType: 'touch',
      });
      fireEvent.pointerLeave(button, { pointerId: 4, pointerType: 'touch' });
      fireEvent.pointerUp(button, { pointerId: 4, pointerType: 'touch' });
      fireEvent.click(button);

      expect(button).toHaveAttribute('data-hold-state', 'idle');
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes over keyboard repeat and stops at the 80-click character quota', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const fetchMock = vi.fn((
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => new Promise<Response>(() => undefined));
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.keyDown(button, { key: ' ', repeat: false });
      fireEvent.keyDown(button, { key: ' ', repeat: true });
      act(() => vi.advanceTimersByTime(400));
      expect(button).toHaveAttribute('data-hold-state', 'active');
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+1');

      act(() => vi.advanceTimersByTime(3_120));
      const feedbackAt79 = document.querySelector('[data-applause-count-popover-open="true"]');
      expect(feedbackAt79).toHaveAttribute('data-current-value', '+79');
      const plusSlotBefore = feedbackAt79?.querySelector('.c-applause-count-popover__slot--symbol');
      expect(plusSlotBefore).toHaveTextContent('+');

      act(() => vi.advanceTimersByTime(40));
      const feedbackAt80 = document.querySelector('[data-applause-count-popover-open="true"]');
      expect(feedbackAt80).toHaveAttribute('data-current-value', '+80');
      expect(feedbackAt80?.querySelector('.c-applause-count-popover__slot--symbol'))
        .toBe(plusSlotBefore);
      expect(plusSlotBefore).toHaveAttribute('data-transition', 'static');

      expect(button).toHaveAttribute('data-hold-state', 'complete');
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+80');

      fireEvent.keyUp(button, { key: ' ' });
      fireEvent.click(button);
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+80');
    } finally {
      vi.useRealTimers();
    }
  });

  it('caps a long press to the authoritative remaining quota and flushes that partial batch', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (isQuotaRequest(input)) return quotaResponse(200, 50);
        return new Promise<Response>(() => undefined);
      });
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 2,
        pointerType: 'touch',
      });
      await act(async () => Promise.resolve());
      act(() => vi.advanceTimersByTime(400 + 8_000));

      expect(button).toHaveAttribute('data-hold-state', 'complete');
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+50');
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(applausePostRequestCodec.decode(
        JSON.parse(String(post?.[1]?.body)) as unknown,
      ).data.increments).toEqual([{ characterId: 2, delta: 50 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts the close delay only after the long-press POST has settled', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    try {
      let resolvePost: ((response: Response) => void) | undefined;
      let postInit: RequestInit | undefined;
      const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (isQuotaRequest(input)) return Promise.resolve(quotaResponse(200, 50));
        if (init?.method === 'POST') {
          postInit = init;
          return new Promise<Response>((resolve) => { resolvePost = resolve; });
        }
        return new Promise<Response>(() => undefined);
      });
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 4,
        pointerType: 'mouse',
      });
      await act(async () => Promise.resolve());
      act(() => vi.advanceTimersByTime(400 + 1_960));
      await act(async () => Promise.resolve());

      expect(button).toHaveAttribute('data-hold-state', 'complete');
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '+50');
      act(() => vi.advanceTimersByTime(2_000));
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
      expect(resolvePost).toBeDefined();
      await act(async () => {
        resolvePost?.(applausePostResponse(postInit, 0, 0));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(store.getCharacterSnapshot(2)).toMatchObject({
        confirmedWeek: 50,
        optimisticDelta: 0,
      });
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toHaveAttribute('data-current-value', '50');
      await act(async () => vi.advanceTimersByTimeAsync(1_499));
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps weekly-rank presentation out of the compact applause action', () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <ApplauseButton character={{ id: character.characterId, name: character.name }} size="compact" />
      </ApplauseProvider>,
    );

    const button = screen.getByRole('button', { name: `为 ${character.name} 点赞` });
    expect(button).toHaveClass('c-applause-button');
    expect(button).not.toHaveClass('c-applause-button--with-rank');
    expect(button.querySelector('.c-applause-rank-badge')).not.toBeInTheDocument();
    expect(button.querySelector('.lucide-heart')).toBeInTheDocument();
    expect(button).toHaveAttribute(
      'aria-description',
      '短按点赞，长按可连续点赞；键盘可按住空格或回车。',
    );
  });

  it('rolls downward without a success pulse when a failed write is discarded', async () => {
    let timerId = 0;
    const timers = new Map<number, { callback: () => void; delayMs: number }>();
    const env: ApplauseClientEnvironment = {
      fetch: vi.fn(async (_input, init) => {
        // Keep weekly ranking unresolved (loading) so discarded writes settle to "…",
        // not read-failed "—". Only the applause write path should fail.
        if (String(init?.method ?? 'GET').toUpperCase() === 'POST') {
          throw new TypeError('network failed');
        }
        return new Promise<Response>(() => undefined);
      }) as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: (callback, delayMs) => {
        timerId += 1;
        timers.set(timerId, { callback, delayMs });
        return timerId as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeout: (timer) => {
        timers.delete(timer as unknown as number);
      },
    };
    render(
      <ToastProvider>
        <ToastBoundApplauseProvider store={authenticatedStore(env)}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ToastBoundApplauseProvider>
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '为 林若悠 点赞' }));
    const idleTimer = [...timers.entries()].find(([, timer]) => timer.delayMs === 1000);
    if (!idleTimer) throw new Error('Expected the client batch idle timer');

    await act(async () => {
      timers.delete(idleTimer[0]);
      idleTimer[1].callback();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toHaveAttribute('data-current-value', '…');
    });
    const feedback = document.querySelector('[data-applause-count-popover-open="true"]');
    expect(feedback?.querySelector('[data-direction="down"]')).toBeInTheDocument();
    expect(feedback?.querySelector('.c-applause-count-popover__heart')).toHaveAttribute('data-pulse', 'false');
    expect(screen.getByText('点赞失败')).toBeInTheDocument();
  });

  it('keeps only the actually clicked instance open while sharing the count', async () => {
    const store = createIdleStore();
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
      </ApplauseProvider>,
    );
    const buttons = screen.getAllByRole('button', { name: '为 林若悠 点赞' });

    fireEvent.click(buttons[0]);
    await waitFor(() => {
      expect(document.querySelectorAll('[data-applause-count-popover-open="true"]')).toHaveLength(1);
    });
    fireEvent.click(buttons[1]);

    await waitFor(() => {
      const openFeedback = document.querySelectorAll('[data-applause-count-popover-open="true"]');
      expect(openFeedback).toHaveLength(1);
      expect(openFeedback[0]).toHaveAttribute('data-current-value', '+2');
    });
    expect(buttons[0]).toHaveAttribute('aria-expanded', 'false');
    expect(buttons[1]).toHaveAttribute('aria-expanded', 'true');
  });

  it('clears feedback immediately when a reused surface switches characters', async () => {
    const store = createIdleStore();
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const { rerender } = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ApplauseButton character={{ id: first.characterId, name: first.name }} />
      </ApplauseProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: `为 ${first.name} 点赞` }));
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });

    rerender(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ApplauseButton character={{ id: second.characterId, name: second.name }} />
      </ApplauseProvider>,
    );

    expect(document.querySelector('.c-applause-count-popover')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `为 ${second.name} 点赞` })).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes 1.5 seconds after the last click and retains the exit frame briefly', () => {
    vi.useFakeTimers();
    try {
      const store = createIdleStore();
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });
      fireEvent.click(button);
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(350));
      expect(screen.getByText('本次已点赞 1 次，本周总数正在确认')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1_150));
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).not.toBeInTheDocument();
      expect(document.querySelector('.c-applause-count-popover')).toHaveAttribute('data-state', 'closed');

      act(() => vi.advanceTimersByTime(100));
      expect(document.querySelector('.c-applause-count-popover')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes on an outside pointer without swallowing the target action', async () => {
    const outsideAction = vi.fn();
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        <button type="button" onClick={outsideAction}>继续浏览</button>
      </ApplauseProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '为 林若悠 点赞' }));
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });
    const outside = screen.getByRole('button', { name: '继续浏览' });

    fireEvent.pointerDown(outside);
    fireEvent.click(outside);

    expect(document.querySelector('[data-applause-count-popover-open="true"]')).not.toBeInTheDocument();
    expect(outsideAction).toHaveBeenCalledTimes(1);
  });

  it('does not own weekly ranking reads when remounted after full-chain freshness expires', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const { store, fetchMock, advance } = createTimedWeeklyStore();
    await act(async () => {
      await store.ensureWeeklyRanking();
    });
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');

    const view = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ToggleMount>
          <ApplauseButton character={{ id: character.characterId, name: character.name }} />
        </ToggleMount>
      </ApplauseProvider>,
    );
    expect(screen.getByRole('button', { name: `为 ${character.name} 点赞` })).toBeInTheDocument();
    expect(weeklyFetchCount(fetchMock)).toBe(1);

    advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(screen.getByRole('button', { name: `为 ${character.name} 点赞` })).toBeInTheDocument();
  });

  it('consumes Escape without moving focus away from the button', async () => {
    const parentKeyDown = vi.fn();
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <div onKeyDown={parentKeyDown}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </div>
      </ApplauseProvider>,
    );
    const button = screen.getByRole('button', { name: '为 林若悠 点赞' });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });

    fireEvent.keyDown(button, { key: 'Escape' });

    expect(document.querySelector('[data-applause-count-popover-open="true"]')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(parentKeyDown).not.toHaveBeenCalled();
  });
});
