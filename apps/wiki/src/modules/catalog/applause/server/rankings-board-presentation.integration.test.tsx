import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { characterPrimaryPortraitFor } from '@daoyuan/content/character/domain';

import { getVersionDataset } from '@/modules/catalog/character/query';
import { RankingsPodium } from '@/modules/catalog/applause/ui/rankings/RankingsPodium';
import { catalogImagePathFromCloudflareSource } from '@/platform/image';
import { resolveWeeklyRankingsBoard } from './rankings-board';
import { tryResolveBoardPresentation } from './rankings-board-presentation';

describe('weekly ranking portrait presentation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders the tagged managed portrait from the catalog without changing the gallery default or fetching images.json', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('unexpected network request'); });
    vi.stubGlobal('fetch', fetchMock);
    const dataset = await getVersionDataset('v54');
    const character = dataset.characters.find(({ name }) => name === '公孙清')!;
    const weeklyPortrait = character.images.find(({ tags }) => tags.includes('WIKI-2026-W33'))!;
    expect(weeklyPortrait.theme).toBe('swimsuit');
    const defaultPortrait = characterPrimaryPortraitFor(character);
    expect(defaultPortrait?.url).not.toBe(weeklyPortrait.url);

    const board = await resolveWeeklyRankingsBoard('2026-W33', {
      readWeeklyRankings: async () => new Map([[character.id, 42]]),
    });
    const presentation = await tryResolveBoardPresentation(board);
    render(<RankingsPodium entries={presentation.entries} />);

    const portrait = screen.getByRole('img', { name: character.name });
    const imageRequest = new URL(portrait.getAttribute('src')!, 'https://wiki.example');
    expect(catalogImagePathFromCloudflareSource(imageRequest.searchParams.get('url')!))
      .toBe(new URL(weeklyPortrait.url).pathname);
    expect(portrait).toHaveAttribute('width', String(weeklyPortrait.width));
    expect(portrait).toHaveAttribute('height', String(weeklyPortrait.height));
    expect(characterPrimaryPortraitFor(character)).toBe(defaultPortrait);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
