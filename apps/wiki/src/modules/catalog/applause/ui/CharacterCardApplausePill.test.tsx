import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../client/client-store';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { ApplauseProvider } from '../client/ApplauseProvider';
import { CharacterCardApplausePill } from './CharacterCardApplausePill';

function createWeeklyStore(rankedCharacterId?: number): ApplauseStore {
  const wallNow = Date.parse('2026-07-10T12:00:00.000Z');
  const asOf = new Date(wallNow).toISOString();
  const periods = getBeijingPeriods(new Date(asOf));
  const weekId = periods.week;
  const weeklyResponse = {
    schemaVersion: 1,
    asOf,
    timezone: 'Asia/Shanghai',
    periods: { week: weekId },
    characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      week: character.characterId === rankedCharacterId ? 10 : 0,
    })),
    featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
      version,
      {
        state: 'ready',
        source: 'current',
        weekId,
        characters: [{
          characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
          week: 0,
        }],
      },
    ])),
  };
  const fullResponse = {
    schemaVersion: 1,
    asOf,
    timezone: 'Asia/Shanghai',
    periods,
    characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => {
      const ranked = character.characterId === rankedCharacterId;
      return {
        characterId: character.characterId,
        counts: {
          day: ranked ? 1 : 0,
          week: ranked ? 10 : 0,
          month: ranked ? 100 : 0,
          year: ranked ? 1_000 : 0,
          total: ranked ? 10_000 : 0,
        },
      };
    }),
  };
  const env: ApplauseClientEnvironment = {
    fetch: vi.fn(async (input) => {
      const payload = String(input).endsWith('/rankings') ? fullResponse : weeklyResponse;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch,
    wallNow: () => wallNow,
    monoNow: () => 0,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
  return new ApplauseStore(env, PUBLISHED_VERSION_KEYS);
}

describe('CharacterCardApplausePill', () => {
  it('combines a resolved rank and applause action into one compact pill', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const store = createWeeklyStore(character.characterId);
    await act(async () => {
      await store.ensureWeeklyRanking();
    });

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterCardApplausePill
          character={{ id: character.characterId, name: character.name }}
        />
      </ApplauseProvider>,
    );

    const button = screen.getByRole('button', { name: `为 ${character.name} 点赞` });
    const pill = button.closest('.c-character-card__applause-pill');
    expect(pill).not.toHaveClass('c-character-applause-pill--modal');
    expect(pill).toHaveAttribute('data-state', 'ranked');
    expect(pill).toHaveAttribute('data-has-rank', 'true');
    expect(screen.getByRole('button', {
      name: `查看 ${character.name} 的热度统计，本周第 1 名`,
    })).toHaveClass('c-character-card__rank-trigger', 'c-applause-stats-trigger');
  });

  it('opens the shared stats popover from the rank badge and restores focus on close', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const store = createWeeklyStore(character.characterId);
    await act(async () => {
      await store.ensureWeeklyRanking();
    });

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterCardApplausePill
          character={{ id: character.characterId, name: character.name }}
        />
      </ApplauseProvider>,
    );

    const statsButton = await screen.findByRole('button', {
      name: `查看 ${character.name} 的热度统计，本周第 1 名`,
    });
    fireEvent.click(statsButton);

    const dialog = await screen.findByRole('dialog', {
      name: `${character.name} 热度统计`,
    });
    await waitFor(() => {
      expect(dialog.querySelectorAll('dd[data-state="confirmed"]')).toHaveLength(5);
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', {
      name: `${character.name} 热度统计`,
    })).not.toBeInTheDocument();
    expect(statsButton).toHaveFocus();
  });

  it('falls back to the applause button when the weekly ranking has no entry', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const store = createWeeklyStore();
    await act(async () => {
      await store.ensureWeeklyRanking();
    });

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterCardApplausePill
          character={{ id: character.characterId, name: character.name }}
        />
      </ApplauseProvider>,
    );

    const button = screen.getByRole('button', { name: `为 ${character.name} 点赞` });
    const pill = button.closest('.c-character-card__applause-pill');
    expect(pill).toHaveAttribute('data-state', 'unranked');
    expect(pill).toHaveAttribute('data-has-rank', 'false');
    expect(pill?.querySelector('.c-character-card__rank-trigger')).not.toBeInTheDocument();
  });
});
