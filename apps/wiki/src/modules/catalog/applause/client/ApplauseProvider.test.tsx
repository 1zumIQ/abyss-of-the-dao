import { describe, expect, it, vi, type Mock } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import {
  StrictMode,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { ApplauseStore, type ApplauseClientEnvironment } from './client-store';
import type { ApplauseStorePort, ApplauseWeeklyRankingSnapshot } from './client-store-contract';
import { APPLAUSE_FULL_CHAIN_FRESH_MS } from '@daoyuan/catalog/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { InertApplauseStore } from './inert-client-store';
import { ApplauseButton } from '../ui/ApplauseButton';
import {
  ApplauseProvider,
  useActivateApplauseStore,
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
  };
}

function createTimedStoreEnv(): {
  env: ApplauseClientEnvironment;
  fetchMock: Mock;
  advance: (ms: number) => void;
  store: ApplauseStore;
} {
  let mono = 0;
  const wallStart = Date.parse('2026-07-10T12:00:00.000Z');
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(weeklyBody(new Date(wallStart + mono).toISOString())), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }));
  const env: ApplauseClientEnvironment = {
    fetch: fetchMock as unknown as typeof fetch,
    wallNow: () => wallStart + mono,
    monoNow: () => mono,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
  return {
    env,
    fetchMock,
    advance: (ms: number) => {
      mono += ms;
    },
    store: new ApplauseStore(env, PUBLISHED_VERSION_KEYS),
  };
}

function weeklyFetchCount(fetchMock: Mock): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/rankings/weekly')).length;
}

describe('ApplauseProvider core boundary', () => {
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

    advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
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

    advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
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

    advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    // Gallery shell stays mounted: virtual card remount must not re-trigger ensureWeeklyRanking.
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(view.getByRole('button', { name: `为 ${character.name} 点赞` })).toBeInTheDocument();
  });
});
