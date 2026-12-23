import { applauseNoticeText } from '@daoyuan/applause/client/provider';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render as renderTree, screen, waitFor, type RenderOptions } from '@testing-library/react';
import * as Clock from 'effect/Clock';
import * as TestClock from 'effect/testing/TestClock';
import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { useState, type ReactNode } from 'react';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import type { ApplauseClientEnvironment } from '@daoyuan/applause/client/store-contract';
import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  applausePostRequestCodec,
  applausePostResponseCodec,
} from '@daoyuan/applause/protocol';
import { formatApplauseAnnouncement, formatFullApplauseCount } from '@daoyuan/applause/client/display';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import {
  ApplauseButton, ApplauseControl, type ApplauseTriggerRenderState, } from './ApplauseButton';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import type { ApplauseGestureController } from './useApplauseLongPress';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const applaudLinRuoyou = t('applaudCharacter', { p0: '林若悠' });

/** The store's and the button's timers run on this virtual clock. */
let test: TestRunner;

beforeEach(async () => {
  test = makeTestRunner();
  await test.runner.runPromiseExit(TestClock.setTime(Date.parse('2026-07-10T12:00:00.000Z')));
});

const frozenClocks: TestRunner[] = [];

afterEach(async () => {
  await test.dispose();
  for (const clock of frozenClocks.splice(0)) await clock.dispose();
});

function frozenClock() {
  const clock = makeTestRunner();
  frozenClocks.push(clock);
  return clock.runner;
}

function render(ui: ReactNode, options: Omit<RenderOptions, 'wrapper'> = {}) {
  return renderTree(ui, {
    ...options,
    wrapper: ({ children }: { children: ReactNode }) => <EffectRunnerProvider runner={test.runner}>{children}</EffectRunnerProvider>,
  });
}

/** Moves the virtual clock inside act, then lets what it set off settle without time passing. */
async function advance(ms: number) {
  await act(async () => {
    await test.advance(ms);
    await test.advance(0);
  });
}

function feedback(): HTMLElement | null {
  const trigger = screen.queryAllByRole('button', { name: new RegExp(`^${t('applaudCharacter', { p0: '.*' })}$`), expanded: true })[0];
  const id = trigger?.getAttribute('aria-controls');
  return id ? document.getElementById(id) : null;
}

/** Pending forever so accidental ranking reads (if any) do not flip character readState. */
function pendingFetch(): typeof fetch {
  return vi.fn(() => new Promise<Response>(() => undefined)) as unknown as typeof fetch;
}

function authenticatedStore(env: ApplauseClientEnvironment): ApplauseStore {
  const store = new ApplauseStore(env);
  store.bindAuthSession('test_auth_session_key_1234');
  return store;
}

function createIdleStore(): ApplauseStore {
  const env: ApplauseClientEnvironment = {
    fetch: pendingFetch(),
    // The store's own clock never moves, so its batching never runs; only the button's timers do.
    runner: frozenClock(),
    wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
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
    runner: test.runner,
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

/** Renders each notice the provider raises, as the Wiki's toast does. */
function NoticeBoundApplauseProvider({
  children,
  store,
}: {
  children: ReactNode;
  store: ApplauseStore;
}) {
  const [notice, setNotice] = useState<ReactNode>(null);
  return (
    <ApplauseProvider store={store} enableLifecycle={false} onNotice={setNotice}>
      {children}
      {notice}
    </ApplauseProvider>
  );
}

function createTimedWeeklyStore(): {
  store: ApplauseStore;
  fetchMock: Mock;
  advance: (ms: number) => Promise<void>;
} {
  // The store's own clock; the button's timers stay on the test's clock.
  const clock = makeTestRunner();
  frozenClocks.push(clock);
  const mono = () => Number(clock.runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000;
  const wallStart = Date.parse('2026-07-10T12:00:00.000Z');
  const fetchMock = vi.fn(async () => {
    const asOf = new Date(wallStart + mono()).toISOString();
    const weekId = getBeijingPeriods(new Date(asOf)).week;
    return new Response(JSON.stringify({
      schemaVersion: 3,
      data: {
        asOf,
        timezone: 'Asia/Shanghai',
        periods: { week: weekId },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
          characterId: character.characterId,
          week: index === 0 ? 10 : 0,
        })),
      },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const env: ApplauseClientEnvironment = {
    fetch: fetchMock as unknown as typeof fetch,
    runner: clock.runner,
    wallNow: () => wallStart + mono(),
  };
  return {
    store: authenticatedStore(env),
    fetchMock,
    advance: (ms: number) => clock.advance(ms),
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

  it('renders an icon-only button, increments immediately, and opens feedback', async () => {
    const parentClick = vi.fn();
    const store = createIdleStore();
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <div onClick={parentClick}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} size="compact" />
        </div>
      </ApplauseProvider>,
    );
    const button = screen.getByRole('button', { name: applaudLinRuoyou });
    expect(button).toHaveAccessibleDescription(/Hold \(or Space\/Enter\) for continuous applause/i);
    expect(button.textContent).toBe('');

    fireEvent.click(button);

    await waitFor(() => {
      expect(feedback()).toBeInTheDocument();
    });
    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(button.textContent).toBe('');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(parentClick).not.toHaveBeenCalled();

    // Settle the debounced feedback announcement inside act instead of in the
    // gap after the test ends.
    await advance(400);
    expect(screen.getByRole('status')).toHaveTextContent('1');
  });

  it('keeps an exhausted character inspectable without incrementing or auto-closing', async () => {
    {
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
      const button = screen.getByRole('button', { name: applaudLinRuoyou });
      expect(button).not.toBeDisabled();
      expect(button).not.toHaveAttribute('aria-disabled');

      fireEvent.click(button);

      expect(feedback()).toBeInTheDocument();
      expect(screen.getByText('0')).toBeInTheDocument();
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);

      await advance(2_000);
      expect(feedback())
        .toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });
      await advance(100);
      expect(feedback()).toBeNull();
    }
  });

  it('reuses the main feedback state machine for a visually empty trigger', async () => {
    const onAction = vi.fn();
    const onFeedbackOpenChange = vi.fn();
    const onStateChange = vi.fn();
    render(
      <ApplauseProvider store={createIdleStore()} enableLifecycle={false}>
        <ApplauseControl
          character={{ id: 2, name: '林若悠' }}
          onAction={onAction}
          onFeedbackOpenChange={onFeedbackOpenChange}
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
    const button = screen.getByRole('button', { name: applaudLinRuoyou });
    expect(button).toBeEmptyDOMElement();

    fireEvent.click(button);

    expect(onAction).toHaveBeenCalledWith(1, false);
    expect(onFeedbackOpenChange).toHaveBeenLastCalledWith(true);
    expect(document.querySelector('[data-current-value="+1"]')).toBeInTheDocument();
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

  describe('gestures', () => {

    /** Renders 林若悠's button over a store whose network answers through `fetchMock`. */
    function renderGestureButton(fetchMock: Mock) {
      const store = createGestureStore(fetchMock);
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      return { store, button: screen.getByRole('button', { name: applaudLinRuoyou }) };
    }

    it('keeps a pointer short press at exactly one increment and suppresses its trailing click', async () => {
      const fetchMock = vi.fn(async (
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => quotaResponse(200));
      const { store, button } = renderGestureButton(fetchMock);

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 1,
        pointerType: 'mouse',
      });
      await advance(0);
      expect(fetchMock.mock.calls.filter(([input]) => isQuotaRequest(input))).toHaveLength(1);

      await advance(399);
      fireEvent.pointerUp(button, { pointerId: 1, pointerType: 'mouse' });
      fireEvent.click(button);

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
    });

    it('cancels the arming gesture after pointer movement without creating an increment', async () => {
      const fetchMock = vi.fn(async (
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => quotaResponse(200));
      const { store, button } = renderGestureButton(fetchMock);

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
      await advance(500);
      fireEvent.pointerUp(button, { pointerId: 3, pointerType: 'touch' });
      fireEvent.click(button);

      expect(feedback()).toBeNull();
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
    });

    it('still cancels a touch gesture that leaves before pointerup', () => {
      const { store, button } = renderGestureButton(vi.fn(async () => quotaResponse(200)));

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 4,
        pointerType: 'touch',
      });
      fireEvent.pointerLeave(button, { pointerId: 4, pointerType: 'touch' });
      fireEvent.pointerUp(button, { pointerId: 4, pointerType: 'touch' });
      fireEvent.click(button);

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
      expect(feedback()).toBeNull();
    });

    it('takes over keyboard repeat and stops at the 80-click character quota', async () => {
      const fetchMock = vi.fn((
        _input: RequestInfo | URL,
        _init?: RequestInit,
      ) => new Promise<Response>(() => undefined));
      const { store, button } = renderGestureButton(fetchMock);

      fireEvent.keyDown(button, { key: ' ', repeat: false });
      fireEvent.keyDown(button, { key: ' ', repeat: true });
      await advance(400);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);

      await advance(3_120);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(79);

      await advance(40);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(80);

      fireEvent.keyUp(button, { key: ' ' });
      fireEvent.click(button);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(80);
    });

    it('caps a long press to the authoritative remaining quota and flushes that partial batch', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (isQuotaRequest(input)) return quotaResponse(200, 50);
        return new Promise<Response>(() => undefined);
      });
      const { store, button } = renderGestureButton(fetchMock);

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 2,
        pointerType: 'touch',
      });
      await advance(0);
      await advance(400 + 8_000);

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(50);
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(applausePostRequestCodec.decode(
        JSON.parse(String(post?.[1]?.body)) as unknown,
      ).data.increments).toEqual([{ characterId: 2, delta: 50 }]);
    });

    it('starts the close delay only after the long-press POST has settled', async () => {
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
      const { store, button } = renderGestureButton(fetchMock);

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 4,
        pointerType: 'mouse',
      });
      await advance(0);
      await advance(400 + 1_960);
      await advance(0);

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(50);
      await advance(2_000);
      expect(feedback()).toBeInTheDocument();
      expect(resolvePost).toBeDefined();
      await act(async () => {
        resolvePost?.(applausePostResponse(postInit, 0, 0));
        await test.advance(0);
      });
      expect(store.getCharacterSnapshot(2)).toMatchObject({
        confirmedWeek: 50,
        optimisticDelta: 0,
      });
      await advance(1_499);
      expect(feedback()).toBeInTheDocument();
      await advance(1);
      expect(feedback()).toBeNull();
    });
  });

  it('rolls downward without a success pulse when a failed write is discarded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const env: ApplauseClientEnvironment = {
      fetch: vi.fn(async (_input, init) => {
        // Keep weekly ranking unresolved (loading) so discarded writes settle to "…",
        // not read-failed "—". Only the applause write path should fail.
        if (String(init?.method ?? 'GET').toUpperCase() === 'POST') {
          throw new TypeError('network failed');
        }
        return new Promise<Response>(() => undefined);
      }) as unknown as typeof fetch,
      runner: test.runner,
    };
    render(
      <NoticeBoundApplauseProvider store={authenticatedStore(env)}>
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
      </NoticeBoundApplauseProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: applaudLinRuoyou }));
    // The client sends the batch once clicking has been idle for a second.
    await advance(1_000);

    await waitFor(() => {
      expect(feedback()).toHaveTextContent('…');
    });
    expect(screen.getByText(applauseNoticeText({ messageKey: 'applauseUnconfirmed' }).en)).toBeInTheDocument();
    expect(warn.mock.calls.map(([line]) => line)).toEqual(['[applause] Sending applause failed.']);
  });

  it('keeps only the actually clicked instance open while sharing the count', async () => {
    const store = createIdleStore();
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        <ApplauseButton character={{ id: 2, name: '林若悠' }} />
      </ApplauseProvider>,
    );
    const buttons = screen.getAllByRole('button', { name: applaudLinRuoyou });

    fireEvent.click(buttons[0]);
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: applaudLinRuoyou, expanded: true })).toHaveLength(1);
    });
    fireEvent.click(buttons[1]);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: applaudLinRuoyou, expanded: true })).toHaveLength(1);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(2);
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
    fireEvent.click(screen.getByRole('button', { name: t('applaudCharacter', { p0: first.name }) }));
    await waitFor(() => {
      expect(feedback()).toBeInTheDocument();
    });

    rerender(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ApplauseButton character={{ id: second.characterId, name: second.name }} />
      </ApplauseProvider>,
    );

    expect(feedback()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('applaudCharacter', { p0: second.name }) })).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes 1.5 seconds after the last click', async () => {
    {
      const store = createIdleStore();
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: applaudLinRuoyou });
      fireEvent.click(button);
      expect(feedback()).toBeInTheDocument();

      await advance(350);
      expect(feedback()).toBeInTheDocument();
      // Before rankings load, the live region announces a pending session count, not a weekly total.
      expect(screen.getByRole('status')).toHaveTextContent(
        formatApplauseAnnouncement({ kind: 'optimistic', numericValue: 1, text: '+1' }),
      );

      await advance(1_150);
      expect(feedback()).not.toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: applaudLinRuoyou }));
    await waitFor(() => {
      expect(feedback()).toBeInTheDocument();
    });
    const outside = screen.getByRole('button', { name: '继续浏览' });

    fireEvent.pointerDown(outside);
    fireEvent.click(outside);

    expect(feedback()).not.toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: t('applaudCharacter', { p0: character.name }) })).toBeInTheDocument();
    expect(weeklyFetchCount(fetchMock)).toBe(1);

    await advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(screen.getByRole('button', { name: t('applaudCharacter', { p0: character.name }) })).toBeInTheDocument();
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
    const button = screen.getByRole('button', { name: applaudLinRuoyou });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => {
      expect(feedback()).toBeInTheDocument();
    });

    fireEvent.keyDown(button, { key: 'Escape' });

    expect(feedback()).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(parentKeyDown).not.toHaveBeenCalled();
  });
});
