import { describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../client/client-store';
import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  type ApplauseCounts,
} from '@daoyuan/catalog/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseProvider, useApplauseCharacterConsumer } from '../client/ApplauseProvider';
import { ApplauseStatsPopover } from './ApplauseStatsPopover';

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
      schemaVersion: 1,
      asOf: TIMESTAMP,
      timezone: 'Asia/Shanghai',
      periods: { week: periods.week },
      characters: characters.map(({ characterId, counts }) => ({ characterId, week: counts.week })),
      featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
        version,
        {
          state: 'ready',
          source: 'current',
          weekId: periods.week,
          characters: [{ characterId: target.characterId, week: targetCounts.week }],
        },
      ])),
    },
    full: {
      schemaVersion: 1,
      asOf: TIMESTAMP,
      timezone: 'Asia/Shanghai',
      periods,
      characters,
    },
  } as const;
}

function createEnvironment(
  fetchImplementation?: ApplauseClientEnvironment['fetch'],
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
    wallNow: () => Date.parse(TIMESTAMP),
    monoNow: () => 0,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
}

function authenticatedStore(env: ApplauseClientEnvironment): ApplauseStore {
  const store = new ApplauseStore(env, PUBLISHED_VERSION_KEYS);
  store.bindAuthSession('test_auth_session_key_1234');
  return store;
}

describe('ApplauseStatsPopover', () => {
  it('does not own weekly ranking reads on mount or remount after full-chain freshness expires', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let mono = 0;
    const wallStart = Date.parse(TIMESTAMP);
    const responses = rankingResponses();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const payload = url.endsWith('/rankings/weekly')
        ? {
            ...responses.weekly,
            asOf: new Date(wallStart + mono).toISOString(),
            periods: { week: getBeijingPeriods(new Date(wallStart + mono)).week },
          }
        : responses.full;
      return new Response(JSON.stringify(payload), {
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

    mono += APPLAUSE_FULL_CHAIN_FRESH_MS + 1;
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });
    await act(async () => {
      view.getByRole('button', { name: 'toggle' }).click();
    });

    expect(weeklyFetchCount(fetchMock)).toBe(1);
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    expect(screen.getByRole('button', { name: /查看 .* 的热度统计/ })).toBeInTheDocument();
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
      name: `查看 ${character.name} 的热度统计，本周排名加载中`,
    });
    expect(trigger).toHaveAttribute('aria-busy', 'true');
    expect(trigger.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-state', 'loading');
    expect(trigger.querySelector('img')).not.toBeInTheDocument();

    resolveWeekly(new Response(JSON.stringify(responses.weekly), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    await screen.findByRole('button', { name: /本周第 2 名/ });
  });

  it('renders a failed weekly ranking as unavailable instead of unranked', async () => {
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
      name: `查看 ${character.name} 的热度统计，本周排名暂不可用`,
    });
    expect(trigger).toHaveAttribute('aria-busy', 'false');
    expect(trigger.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-state', 'failed');
    expect(trigger).toHaveTextContent('?');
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
      name: `查看 ${character.name} 的热度统计，本周第 2 名`,
    });
    await waitFor(() => {
      expect(trigger.querySelector('img')).toHaveAttribute(
        'src',
        '/rank-logos/runtime/rank-2.webp',
      );
    });
    expect(trigger).not.toHaveClass('c-icon-button');
    expect(trigger).toHaveAttribute('title', `查看 ${character.name} 的热度统计，本周第 2 名`);
    expect(env.fetch).toHaveBeenCalledTimes(1);
    expect(env.fetch).toHaveBeenLastCalledWith(
      '/api/v1/characters/applause/rankings/weekly',
      expect.any(Object),
    );

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    await waitFor(() => {
      expect(dialog.querySelectorAll('dd[data-state="confirmed"]')).toHaveLength(5);
    });
    expect(env.fetch).toHaveBeenCalledTimes(2);
    expect(env.fetch).toHaveBeenLastCalledWith(
      '/api/v1/characters/applause/rankings',
      expect.any(Object),
    );
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('320')).toBeInTheDocument();
    expect(screen.getByText('2,400')).toBeInTheDocument();
    expect(screen.getByText('5,600')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(dialog.querySelectorAll('.c-applause-stats-popover__rank-number')).toHaveLength(1);
    expect(dialog.querySelector('.c-applause-stats-popover__row--total dt')).toHaveTextContent(
      '总计第 2 名#2',
    );
    expect(dialog.querySelectorAll('[data-applause-rank-logo-slot="ranked"]')).toHaveLength(5);
    const featuredRow = dialog.querySelector('[data-applause-period="week"]');
    expect(featuredRow).toHaveClass('c-applause-stats-popover__row--featured');
    expect(featuredRow).not.toHaveAttribute('aria-selected');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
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

    const trigger = await screen.findByRole('button', { name: /本周第 2 名/ });
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    await waitFor(() => expect(fullRankingFetchCount(fetchMock)).toBe(1));
    expect(fullRankingFetchCount(fetchMock)).toBe(1);

    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    await waitFor(() => expect(fullRankingFetchCount(fetchMock)).toBe(2));
  });

  it('switches between confirmed stats and transient like feedback without swallowing the like', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseButton character={{ id: character.characterId, name: character.name }} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>,
    );
    const likeButton = screen.getByRole('button', { name: `为 ${character.name} 点赞` });
    const statsButton = await screen.findByRole('button', { name: /查看 .* 的热度统计/ });

    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    fireEvent.click(likeButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).toBeInTheDocument();
    });
    expect(document.querySelector('[data-applause-count-popover-open="true"]')).toHaveAttribute('data-current-value', '81');

    fireEvent.click(statsButton);
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: `${character.name} 热度统计` })).toBeInTheDocument();
    });
  });

  it('lets another real action-band trigger take over in the same pointer action', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const shareAction = vi.fn();
    render(
      <ApplauseProvider store={authenticatedStore(createEnvironment())} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <div className="c-character-detail__hero-actions">
          <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
          <button type="button" onClick={shareAction}>分享</button>
        </div>
      </ApplauseProvider>,
    );
    const statsButton = await screen.findByRole('button', { name: /查看 .* 的热度统计/ });
    const shareButton = screen.getByRole('button', { name: '分享' });
    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} 热度统计` });

    fireEvent.pointerDown(shareButton);
    fireEvent.click(shareButton);

    expect(shareAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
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
            收藏
          </button>
        </div>
      </ApplauseProvider>,
    );
    const statsButton = await screen.findByRole('button', { name: /查看 .* 的热度统计/ });
    const favoriteButton = screen.getByRole('button', { name: '收藏' });
    fireEvent.click(statsButton);
    await screen.findByRole('dialog', { name: `${character.name} 热度统计` });

    fireEvent.pointerDown(favoriteButton);
    fireEvent.click(favoriteButton);

    expect(favoritePointerDown).toHaveBeenCalledTimes(1);
    expect(favoriteAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: `${character.name} 热度统计` })).not.toBeInTheDocument();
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
      name: new RegExp(`查看 ${firstCharacter.name} 的热度统计`),
    });
    const secondTrigger = await screen.findByRole('button', {
      name: new RegExp(`查看 ${secondCharacter.name} 的热度统计`),
    });
    fireEvent.click(firstTrigger);
    await screen.findByRole('dialog', { name: `${firstCharacter.name} 热度统计` });

    fireEvent.pointerDown(secondTrigger);
    fireEvent.click(secondTrigger);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', {
        name: `${firstCharacter.name} 热度统计`,
      })).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', {
        name: `${secondCharacter.name} 热度统计`,
      })).toBeInTheDocument();
    });
  });

  it('keeps a successful weekly row when the full ranking read fails', async () => {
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

    const trigger = await screen.findByRole('button', { name: /本周第 2 名/ });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    await waitFor(() => {
      expect(dialog.querySelectorAll('dd[data-state="unavailable"]')).toHaveLength(4);
    });
    expect(dialog.querySelector('[data-applause-period="week"] dd')).toHaveTextContent('80');
    expect(dialog.querySelector('[data-applause-period="week"] [data-applause-rank-logo-slot="ranked"]')).toBeInTheDocument();
    expect(screen.getAllByText('暂时无法读取热度统计')).toHaveLength(4);
  });

  it('invalidates an expired period badge together with its count while preserving total rank', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let monoNow = 0;
    const env = createEnvironment();
    env.monoNow = () => monoNow;
    const store = authenticatedStore(env);
    const renderUi = () => (
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterFetchOwner characterId={character.characterId} />
        <ApplauseStatsPopover character={{ id: character.characterId, name: character.name }} />
      </ApplauseProvider>
    );
    const view = render(renderUi());

    const trigger = await screen.findByRole('button', { name: /本周第 2 名/ });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: `${character.name} 热度统计` });
    await waitFor(() => {
      expect(dialog.querySelectorAll('dd[data-state="confirmed"]')).toHaveLength(5);
    });
    const dayBoundary = store.getRankingSnapshot().periodBoundaryDeadlinesMono?.day;
    if (dayBoundary === undefined) throw new Error('Expected a day boundary');

    monoNow = dayBoundary;
    view.rerender(renderUi());

    const dayRow = dialog.querySelector('[data-applause-period="day"]');
    expect(dayRow?.querySelector('dd')).toHaveAttribute('data-state', 'unavailable');
    expect(dayRow?.querySelector('[data-applause-rank-logo-slot]')).toHaveAttribute(
      'data-applause-rank-logo-slot',
      'failed',
    );
    expect(dialog.querySelector('.c-applause-stats-popover__row--total dd')).toHaveTextContent('5,600');
    expect(screen.getByText('#2')).toBeInTheDocument();
  });
});
