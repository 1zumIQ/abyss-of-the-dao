import { afterEach, describe, expect, it, vi } from 'vitest';
import { findEdgeCharacterByName } from './edge-data';

describe('edge data lookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches index and single character files for a concrete version', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/edge-data/v51/index.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          generatedAt: '2026-06-08T00:00:00.000Z',
          characters: [{ id: 7, name: '林若悠', aliases: ['玉灵宫圣女'] }],
        });
      }
      if (url.endsWith('/edge-data/v51/characters/7.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          character: {
            id: 7,
            name: '林若悠',
            aliases: ['玉灵宫圣女'],
            enabled: true,
            sourceComment: '详细人物:林若悠',
            affiliation: '玉灵宫',
            gender: '女',
            world: '仙界',
            realm: '玄仙初期',
            realmTier: '玄仙境',
            rawText: '林若悠',
            image: 'lin.png',
          },
        });
      }
      return new Response('missing', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const character = await findEdgeCharacterByName('https://example.test', 'v51', '玉灵宫圣女');

    expect(character?.name).toBe('林若悠');
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/edge-data/v51/index.json', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/edge-data/v51/characters/7.json', expect.any(Object));
  });

  it('rejects latest as an invalid runtime version', async () => {
    await expect(findEdgeCharacterByName('https://example.test', 'latest', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('rejects malformed index entries without fetching a character file', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/edge-data/v51/index.json')) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: 'v51',
          generatedAt: '2026-06-08T00:00:00.000Z',
          characters: [{ id: 7, name: '林若悠', aliases: '玉灵宫圣女' }],
        });
      }
      return Response.json({
        schemaVersion: 1,
        sourceVersion: 'v51',
        character: {
          id: 7,
          name: '林若悠',
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(findEdgeCharacterByName('https://example.test', 'v51', '玉灵宫圣女')).rejects.toThrow('Invalid edge index');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
