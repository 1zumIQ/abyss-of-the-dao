import { act, render, screen } from '@testing-library/react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../applause/client-store';
import { getBeijingPeriods } from '../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../applause/registry';
import { CONCRETE_VERSION_KEYS } from '../config/versions';
import { ApplauseProvider } from './ApplauseProvider';
import { CharacterCardApplausePill } from './CharacterCardApplausePill';

function createWeeklyStore(rankedCharacterId?: number): ApplauseStore {
  const wallNow = Date.parse('2026-07-10T12:00:00.000Z');
  const env: ApplauseClientEnvironment = {
    fetch: jest.fn(async () => {
      const asOf = new Date(wallNow).toISOString();
      const weekId = getBeijingPeriods(new Date(asOf)).week;
      return new Response(JSON.stringify({
        schemaVersion: 1,
        asOf,
        timezone: 'Asia/Shanghai',
        periods: { week: weekId },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
          characterId: character.characterId,
          week: character.characterId === rankedCharacterId ? 10 : 0,
        })),
        featuredTopByVersion: Object.fromEntries(CONCRETE_VERSION_KEYS.map((version) => [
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
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch,
    wallNow: () => wallNow,
    monoNow: () => 0,
    setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => undefined,
  };
  return new ApplauseStore(env);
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
    expect(pill).toHaveAttribute('data-state', 'ranked');
    expect(pill).toHaveAttribute('data-has-rank', 'true');
    expect(screen.getByRole('img', { name: '第 1 名' })).toHaveClass('c-character-card__rank-badge');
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
    expect(pill?.querySelector('.c-character-card__rank-badge')).not.toBeInTheDocument();
  });
});
