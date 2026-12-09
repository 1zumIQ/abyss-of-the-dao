import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import type { ApplauseClientEnvironment } from '@daoyuan/applause/client/store-contract';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import { CharacterCardApplausePill } from './CharacterCardApplausePill';

function createWeeklyStore(rankedCharacterId?: number): ApplauseStore {
  const wallNow = Date.parse('2026-07-10T12:00:00.000Z');
  const asOf = new Date(wallNow).toISOString();
  const periods = getBeijingPeriods(new Date(asOf));
  const weekId = periods.week;
  const weeklyResponse = {
    schemaVersion: 3,
    data: {
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: weekId },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        week: character.characterId === rankedCharacterId ? 10 : 0,
      })),
    },
  };
  const fullResponse = {
    schemaVersion: 3,
    data: {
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
    },
  };
  const env: ApplauseClientEnvironment = {
    fetch: vi.fn(async (input) => {
      const payload = String(input).endsWith('/rankings') ? fullResponse : weeklyResponse;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch,
    // This clock never moves, so the store's timers never run.
    runner: frozenClock(),
    wallNow: () => wallNow,
  };
  return new ApplauseStore(env);
}


const frozenClocks: TestRunner[] = [];

afterEach(async () => {
  for (const clock of frozenClocks.splice(0)) await clock.dispose();
});

function frozenClock() {
  const clock = makeTestRunner();
  frozenClocks.push(clock);
  return clock.runner;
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

    expect(screen.getByRole('button', { name: `Applaud ${character.name}` })).toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: `View ${character.name} popularity, this week: Rank 1`,
    })).toBeInTheDocument();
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
      name: `View ${character.name} popularity, this week: Rank 1`,
    });
    fireEvent.click(statsButton);

    await screen.findByRole('dialog', {
      name: `${character.name} popularity`,
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', {
      name: `${character.name} popularity`,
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

    expect(screen.getByRole('button', { name: `Applaud ${character.name}` })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^View .* popularity, this week:/ })).not.toBeInTheDocument();
  });
});
