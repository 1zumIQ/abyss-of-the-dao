import { act, render, screen } from '@testing-library/react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../applause/client-store';
import { getBeijingPeriods } from '../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../applause/registry';
import { ApplauseProvider } from './ApplauseProvider';
import { CharacterCardRankBadge } from './CharacterCardRankBadge';

function createRankedStore(): ApplauseStore {
  const wallNow = Date.parse('2026-07-10T12:00:00.000Z');
  const env: ApplauseClientEnvironment = {
    fetch: jest.fn(async () => {
      const asOf = new Date(wallNow).toISOString();
      return new Response(JSON.stringify({
        schemaVersion: 1,
        asOf,
        timezone: 'Asia/Shanghai',
        periods: { week: getBeijingPeriods(new Date(asOf)).week },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
          characterId: character.characterId,
          week: index === 0 ? 10 : 0,
        })),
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

describe('CharacterCardRankBadge', () => {
  it('presents the weekly rank as an independent, labelled card surface', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const store = createRankedStore();
    await act(async () => {
      await store.ensureWeeklyRanking();
    });

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <CharacterCardRankBadge characterId={character.characterId} />
      </ApplauseProvider>,
    );

    const badge = screen.getByRole('img', { name: '第 1 名' });
    expect(badge).toHaveClass('c-character-card__rank-badge');
    expect(badge).toHaveAttribute('data-state', 'ranked');
    expect(badge.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-tier', 'rank-1');
  });
});
