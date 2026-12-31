import * as Clock from 'effect/Clock';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import type { ApplauseClientEnvironment } from '@daoyuan/applause/client/store-contract';
import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
} from '@daoyuan/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
  type ApplauseCounts,
} from '@daoyuan/applause/domain';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseProvider, useApplauseCharacterConsumer } from '@daoyuan/applause/client/provider';
import { ApplauseStatsPopover } from './ApplauseStatsPopover';

function feedback(): HTMLElement | null {
  const trigger = screen.queryAllByRole('button', { name: /^Applaud .*$/, expanded: true })[0];
  const id = trigger?.getAttribute('aria-controls');
  return id ? document.getElementById(id) : null;
}

const TIMESTAMP = '2026-07-10T12:00:00.000Z';

/** Mirrors modal/standalone shells: owns weekly fetch lifecycle for the character. */
function CharacterFetchOwner({ characterId }: { characterId: number }) {
  useApplauseCharacterConsumer(characterId);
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

function weeklyFetchCount(fetchMock: Mock): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/rankings/weekly')).length;
}

function fullRankingFetchCount(fetchMock: Mock): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/rankings')).length;
}

function rankingResponses() {
  const periods = getBeijingPeriods(new Date(TIMESTAMP));
  const target = ACTIVE_APPLAUSE_CHARACTERS[0];
  const targetCounts: ApplauseCounts = {
    day: 12,
    week: 80,
    month: 320,
    year: 2400,
    total: 5600,
  };
  const leaderCounts: ApplauseCounts = {
    day: 24,
    week: 120,
    month: 640,
    year: 4800,
    total: 7200,
  };
  const zeroCounts: ApplauseCounts = { day: 0, week: 0, month: 0, year: 0, total: 0 };
  const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
    characterId: character.characterId,
    counts: character.characterId === target.characterId
      ? targetCounts
      : index === 1
        ? leaderCounts
        : zeroCounts,
  }));
  return {
    weekly: {
      schemaVersion: 3,
      data: {
        asOf: TIMESTAMP,
        timezone: 'Asia/Shanghai',
        periods: { week: periods.week },
        characters: characters.map(({ characterId, counts }) => ({ characterId, week: counts.week })),
      },
    },
    full: {
      schemaVersion: 3,
      data: {
        asOf: TIMESTAMP,
        timezone: 'Asia/Shanghai',
        periods,
        characters,
      },
    },
  } as const;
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

function createEnvironment(
  fetchImplementation?: ApplauseClientEnvironment['fetch'],
  clock: TestRunner = testClock(),
): ApplauseClientEnvironment {
  const responses = rankingResponses();
  return {
    fetch: fetchImplementation ?? vi.fn(async (input) => {
      const url = String(input);
      const payload = url.endsWith('/rankings/weekly') ? responses.weekly : responses.full;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch,
    // Unless a test moves this clock, the store's timers never run.
    runner: clock.runner,
    wallNow: () => Date.parse(TIMESTAMP),
  };
}

/** The store notes each failed read on the console; a test that provokes one says which. */
function expectConsoleNotes(): (note: string) => void {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  return (note) => { expect(warn.mock.calls.map(([line]) => line)).toContain(note); };
}

function authenticatedStore(env: ApplauseClientEnvironment): ApplauseStore {
  const store = new ApplauseStore(env);
  store.bindAuthSession('test_auth_session_key_1234');
  return store;
}

describe('ApplauseStatsPopover', () => {
  it('does not own weekly ranking reads on mount or remount after full-chain freshness expires', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const clock = testClock();
    const wallStart = Date.parse(TIMESTAMP);
    const responses = rankingResponses();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const payload = url.endsWith('/rankings/weekly')
        ? {
            ...responses.weekly,
            data: {
              ...responses.weekly.data,
              asOf: new Date(wallStart + monotonicMs(clock)).toISOString(),
              periods: { week: getBeijingPeriods(new Date(wallStart + monotonicMs(clock))).week },
            },
          }
        : responses.full;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const env: ApplauseClientEnvironment = {
      fetch: fetchMock as unknown as typeof fetch,
      runner: clock.runner,
      wallNow: () => wallStart + monotonicMs(clock),
    };
    const store = authenticatedStore(env);
    await act(async () => {
      await store.ensureWeeklyRanking();
    });
    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');

    const view = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <ToggleMount>
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
        </ToggleMount>
      </ApplauseProvider>,
    );
    // Passive leaf alone: no CharacterFetchOwner — must not issue ranking reads.
    expect(weeklyFetchCount(fetchMock)).toBe(1);

    await clock.advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(screen.getByRole('button', { name: /^View .* popularity, this week:/ })).toBeInTheDocument();
  });

  it('keeps a same-size busy badge while the weekly ranking is unresolved', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const responses = rankingResponses();
    let resolveWeekly!: (response: Response) => void;
    const env = createEnvironment(vi.fn(() => new Promise<Response>((resolve) => {
      resolveWeekly = resolve;
    })) as unknown as typeof fetch);
    render(
      <ApplauseProvider store={authenticatedStore(env)} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );

    const trigger = screen.getByRole('button', {
      name: `View ${character.name} popularity, this week: Loading rank`,
    });
    expect(trigger).toHaveAttribute('aria-busy', 'true');

    resolveWeekly(new Response(JSON.stringify(responses.weekly), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    await screen.findByRole('button', { name: /this week: Rank 2/ });
  });

  it('renders a failed weekly ranking as unavailable instead of unranked', async () => {
    const expectNote = expectConsoleNotes();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const env = createEnvironment(vi.fn(async () => {
      throw new TypeError('network unavailable');
    }) as unknown as typeof fetch);
    render(
      <ApplauseProvider store={authenticatedStore(env)} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );

    const trigger = await screen.findByRole('button', {
      name: `View ${character.name} popularity, this week: Rank unavailable`,
    });
    expect(trigger).toHaveAttribute('aria-busy', 'false');
    expect(trigger).toHaveTextContent('?');
    expectNote('[applause] Reading the weekly applause rankings failed.');
  });

  it('loads the weekly badge first, then lazily renders five ranked values on click', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const parentEscape = vi.fn();
    const env = createEnvironment();
    render(
      <ApplauseProvider store={authenticatedStore(env)} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <div onKeyDown={parentEscape}>
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
        </div>
      </ApplauseProvider>,
    );

    const trigger = await screen.findByRole('button', {
      name: `View ${character.name} popularity, this week: Rank 2`,
    });
    expect(env.fetch).toHaveBeenCalledTimes(1);
    expect(env.fetch).toHaveBeenLastCalledWith(
      '/api/v1/characters/applause/rankings/weekly',
      expect.any(Object),
    );

    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });
    await waitFor(() => {
      expect(screen.getByText('12')).toBeInTheDocument();
      expect(screen.getByText('80')).toBeInTheDocument();
      expect(screen.getByText('320')).toBeInTheDocument();
      expect(screen.getByText('2,400')).toBeInTheDocument();
      expect(screen.getByText('5,600')).toBeInTheDocument();
      expect(screen.getByText('#2')).toBeInTheDocument();
    });
    expect(env.fetch).toHaveBeenCalledTimes(2);
    expect(env.fetch).toHaveBeenLastCalledWith(
      '/api/v1/characters/applause/rankings',
      expect.any(Object),
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: `${character.name} popularity` })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(parentEscape).not.toHaveBeenCalled();
  });

  it('requests full rankings on every open without polling while the Popover stays open', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const env = createEnvironment();
    const fetchMock = env.fetch as Mock;
    render(
      <ApplauseProvider store={authenticatedStore(env)} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );

    const trigger = await screen.findByRole('button', { name: /this week: Rank 2/ });
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });
    await waitFor(() => expect(fullRankingFetchCount(fetchMock)).toBe(1));

    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog', { name: `${character.name} popularity` })).not.toBeInTheDocument();
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });
    await waitFor(() => expect(fullRankingFetchCount(fetchMock)).toBe(2));
  });

  it('switches between confirmed stats and transient like feedback without swallowing the like', async () => {
    const expectNote = expectConsoleNotes();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseButton character={{ id: character.characterId, name: character.name }} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );
    const likeButton = screen.getByRole('button', { name: `Applaud ${character.name}` });
    const statsButton = await screen.findByRole('button', { name: /^View .* popularity, this week:/ });

    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });
    fireEvent.click(likeButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: `${character.name} popularity` })).not.toBeInTheDocument();
      expect(feedback()).toBeInTheDocument();
    });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('81'));

    fireEvent.click(statsButton);
    await waitFor(() => {
      expect(feedback()).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: `${character.name} popularity` })).toBeInTheDocument();
    });
    expectNote('[applause] Reading the applause quota failed.');
  });

  it('lets another real action-band trigger take over in the same pointer action', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const shareAction = vi.fn();
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <div className="c-character-detail__hero-actions">
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
          <button type="button" onClick={shareAction}>Share</button>
        </div>
      </ApplauseProvider>,
    );
    const statsButton = await screen.findByRole('button', { name: /^View .* popularity, this week:/ });
    const shareButton = screen.getByRole('button', { name: "Share" });
    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });

    fireEvent.pointerDown(shareButton);
    fireEvent.click(shareButton);

    expect(shareAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: `${character.name} popularity` })).not.toBeInTheDocument();
  });

  it('lets a card favorite take over in the same pointer action', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const favoritePointerDown = vi.fn();
    const favoriteAction = vi.fn();
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <div className="c-character-card">
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
          <button
            type="button"
            className="c-character-card__favorite"
            onPointerDown={favoritePointerDown}
            onClick={favoriteAction}
          >
            Favorites
          </button>
        </div>
      </ApplauseProvider>,
    );
    const statsButton = await screen.findByRole('button', { name: /^View .* popularity, this week:/ });
    const favoriteButton = screen.getByRole('button', { name: "Favorites" });
    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });

    fireEvent.pointerDown(favoriteButton);
    fireEvent.click(favoriteButton);

    expect(favoritePointerDown).toHaveBeenCalledTimes(1);
    expect(favoriteAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: `${character.name} popularity` })).not.toBeInTheDocument();
  });

  it('lets another rank trigger take over in the same pointer action', async () => {
    const firstCharacter = ACTIVE_APPLAUSE_CHARACTERS[0];
    const secondCharacter = ACTIVE_APPLAUSE_CHARACTERS[1];
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={firstCharacter.characterId} />
        <CharacterFetchOwner characterId={secondCharacter.characterId} />
        <ApplauseStatsPopover character={{ id: firstCharacter.characterId, name: firstCharacter.name }} />
        <ApplauseStatsPopover character={{ id: secondCharacter.characterId, name: secondCharacter.name }} />
      </ApplauseProvider>,
    );

    const firstTrigger = await screen.findByRole('button', {
      name: new RegExp(`View ${firstCharacter.name} popularity`),
    });
    const secondTrigger = await screen.findByRole('button', {
      name: new RegExp(`View ${secondCharacter.name} popularity`),
    });
    fireEvent.click(firstTrigger);
    await screen.findByRole('dialog', { name: `${firstCharacter.name} popularity` });

    fireEvent.pointerDown(secondTrigger);
    fireEvent.click(secondTrigger);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', {
        name: `${firstCharacter.name} popularity`,
      })).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', {
        name: `${secondCharacter.name} popularity`,
      })).toBeInTheDocument();
    });
  });

  it('keeps a successful weekly row when the full ranking read fails', async () => {
    const expectNote = expectConsoleNotes();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const responses = rankingResponses();
    const env = createEnvironment(vi.fn(async (input) => {
      if (String(input).endsWith('/rankings/weekly')) {
        return new Response(JSON.stringify(responses.weekly), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new TypeError('network unavailable');
    }) as unknown as typeof fetch);
    render(
      <ApplauseProvider store={authenticatedStore(env)} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );

    const trigger = await screen.findByRole('button', { name: /this week: Rank 2/ });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: `${character.name} popularity` });
    expect(within(dialog).getByText('80')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("Popularity unavailable")).toHaveLength(4);
    });
    expectNote('[applause] Reading the applause rankings failed.');
  });

  it('invalidates an expired period badge together with its count while preserving total rank', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const clock = testClock();
    const env = createEnvironment(undefined, clock);
    const store = authenticatedStore(env);
    const renderUi = () => (
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>
    );
    const view = render(renderUi());

    const trigger = await screen.findByRole('button', { name: /this week: Rank 2/ });
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} popularity` });
    await waitFor(() => {
      expect(screen.getByText('5,600')).toBeInTheDocument();
    });
    const dayBoundary = store.getRankingSnapshot().periodBoundaryDeadlinesMono?.day;
    if (dayBoundary === undefined) throw new Error('Expected a day boundary');

    await act(() => clock.advance(dayBoundary - monotonicMs(clock)));
    view.rerender(renderUi());

    await waitFor(() => {
      expect(screen.getByText("Popularity unavailable")).toBeInTheDocument();
    });
    expect(screen.getByText('5,600')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
  });
});
