import * as Clock from 'effect/Clock';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  StrictMode,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { ApplauseStore } from './client-store';
import type {
  ApplauseClientEnvironment,
  ApplauseGlobalSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';
import { APPLAUSE_FULL_CHAIN_FRESH_MS } from '@daoyuan/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { InertApplauseStore } from './inert-client-store';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { ApplauseButton } from '@daoyuan/applause/ui';
import {
  ApplauseProvider,
  useActivateApplauseStore,
  useApplauseFailureText,
  applauseNoticeText,
  useApplauseStore,
  useApplauseWeeklyConsumer,
  useApplauseWeeklyRanking,
} from './ApplauseProvider';

function StoreProbe({ onStore }: { onStore: (store: ApplauseStorePort) => void }) {
  onStore(useApplauseStore());
  return null;
}

function ActivationProbe({ factory }: { factory: () => ApplauseStorePort }) {
  const activate = useActivateApplauseStore();
  useLayoutEffect(() => {
    activate(factory);
  }, [activate, factory]);
  return null;
}

function PassiveWeeklyProbe({
  onSnapshot,
}: {
  onSnapshot?: (snapshot: ApplauseWeeklyRankingSnapshot) => void;
}) {
  const snapshot = useApplauseWeeklyRanking();
  onSnapshot?.(snapshot);
  return null;
}

function ActiveWeeklyProbe() {
  useApplauseWeeklyConsumer();
  return null;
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

function weeklyBody(asOf: string) {
  const weekId = getBeijingPeriods(new Date(asOf)).week;
  return {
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
  };
}


/** Store clocks for the test; one that is never advanced runs no timers at all. */
const clocks: TestRunner[] = [];

afterEach(async () => {
  for (const clock of clocks.splice(0)) await clock.dispose();
});

function testClock(): TestRunner {
  const clock = makeTestRunner();
  clocks.push(clock);
  return clock;
}

function monotonicMs(clock: TestRunner): number {
  return Number(clock.runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000;
}

function createTimedStoreEnv(): {
  env: ApplauseClientEnvironment;
  fetchMock: Mock;
  advance: (ms: number) => Promise<void>;
  store: ApplauseStore;
} {
  const clock = testClock();
  const mono = () => monotonicMs(clock);
  const wallStart = Date.parse('2026-07-10T12:00:00.000Z');
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(weeklyBody(new Date(wallStart + mono()).toISOString())), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }));
  const env: ApplauseClientEnvironment = {
    fetch: fetchMock as unknown as typeof fetch,
    runner: clock.runner,
    wallNow: () => wallStart + mono(),
  };
  return {
    env,
    fetchMock,
    advance: (ms: number) => clock.advance(ms),
    store: new ApplauseStore(env),
  };
}

function weeklyFetchCount(fetchMock: Mock): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/rankings/weekly')).length;
}

describe('ApplauseProvider core boundary', () => {
  it('uses the host locale and cooldown for a rate-limited applause reply', () => {
    function Reply() {
      const failureText = useApplauseFailureText();
      return <p>{failureText({ messageKey: 'applauseTooFast', retryAfterSeconds: 17, writes: [] })}</p>;
    }
    render(<LocaleProvider initialLocale="zh"><Reply /></LocaleProvider>);
    expect(screen.getByText(applauseNoticeText({ messageKey: 'applauseTooFast', retryAfterSeconds: 17 }).zh)).toBeInTheDocument();
  });

  it('localizes a notice by its key', async () => {
    const snapshot: ApplauseGlobalSnapshot = {
      writeDisabled: false,
      writeDisabledUntilMono: 0,
      readDisabled: false,
      readDisabledUntilMono: 0,
      notice: { id: 1, messageKey: 'weeklyRankingsFailed' },
    };
    class NoticeStore extends InertApplauseStore {
      override getGlobalSnapshot = () => snapshot;
    }
    const store = new NoticeStore();
    function NoticeHarness() {
      const [notice, setNotice] = useState<ReactNode>(null);
      return <ApplauseProvider store={store} enableLifecycle={false} onNotice={setNotice}>{notice}</ApplauseProvider>;
    }
    render(
      <LocaleProvider initialLocale="zh"><NoticeHarness /></LocaleProvider>,
    );
    expect(await screen.findByText('周榜加载失败', { exact: false })).toBeInTheDocument();
  });

  it('keeps the document provider inert until an applause consumer installs the core', () => {
    let currentStore: ApplauseStorePort | undefined;
    render(
      <ApplauseProvider enableLifecycle={false}>
        <StoreProbe onStore={(store) => { currentStore = store; }} />
      </ApplauseProvider>,
    );

    expect(currentStore).toBeInstanceOf(InertApplauseStore);
    expect(currentStore?.getGlobalSnapshot()).toEqual({
      writeDisabled: false,
      writeDisabledUntilMono: 0,
      readDisabled: false,
      readDisabledUntilMono: 0,
    });
  });

  it('installs one document-wide store across concurrent boundaries and Strict Mode replay', () => {
    const activeStore = new InertApplauseStore();
    const factory = vi.fn(() => activeStore);
    let currentStore: ApplauseStorePort | undefined;
    render(
      <StrictMode>
        <ApplauseProvider enableLifecycle={false}>
          <ActivationProbe factory={factory} />
          <ActivationProbe factory={factory} />
          <StoreProbe onStore={(store) => { currentStore = store; }} />
        </ApplauseProvider>
      </StrictMode>,
    );

    expect(factory).toHaveBeenCalledTimes(1);
    expect(currentStore).toBe(activeStore);
  });

  it('retains an explicitly provided test store when a consumer boundary mounts', () => {
    const providedStore = new InertApplauseStore();
    const factory = vi.fn(() => new InertApplauseStore());
    let currentStore: ApplauseStorePort | undefined;
    render(
      <ApplauseProvider store={providedStore} enableLifecycle={false}>
        <ActivationProbe factory={factory} />
        <StoreProbe onStore={(store) => { currentStore = store; }} />
      </ApplauseProvider>,
    );

    expect(factory).not.toHaveBeenCalled();
    expect(currentStore).toBe(providedStore);
  });
});

describe('ApplauseProvider weekly ranking ownership', () => {
  it('does not issue ranking reads when only passive weekly subscribers remount after freshness expires', async () => {
    const { store, fetchMock, advance } = createTimedStoreEnv();
    await act(async () => {
      await store.ensureWeeklyRanking();
    });
    expect(weeklyFetchCount(fetchMock)).toBe(1);

    let latestSnapshot: ApplauseWeeklyRankingSnapshot | undefined;
    const view = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ToggleMount>
          <PassiveWeeklyProbe onSnapshot={(snapshot) => { latestSnapshot = snapshot; }} />
        </ToggleMount>
      </ApplauseProvider>,
    );
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(latestSnapshot).toMatchObject({ state: 'ready' });

    await advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    latestSnapshot = undefined;
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(latestSnapshot).toMatchObject({ state: 'ready' });
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
  });

  it('reuses the same-week snapshot when an active weekly surface remounts after server freshness expires', async () => {
    const { store, fetchMock, advance } = createTimedStoreEnv();
    const view = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ToggleMount>
          <ActiveWeeklyProbe />
        </ToggleMount>
      </ApplauseProvider>,
    );
    await waitFor(() => {
      expect(weeklyFetchCount(fetchMock)).toBe(1);
    });

    await advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
  });

  it('keeps a long-lived active shell owner while real ApplauseButton remounts without extra ranking reads', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const { store, fetchMock, advance } = createTimedStoreEnv();
    const view = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ActiveWeeklyProbe />
        <ToggleMount>
          <ApplauseButton character={{ id: character.characterId, name: character.name }} />
        </ToggleMount>
      </ApplauseProvider>,
    );
    await waitFor(() => {
      expect(weeklyFetchCount(fetchMock)).toBe(1);
    });
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');

    await advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    // Gallery shell stays mounted: virtual card remount must not re-trigger ensureWeeklyRanking.
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(view.getByRole('button', { name: `Applaud ${character.name}` })).toBeInTheDocument();
  });
});
