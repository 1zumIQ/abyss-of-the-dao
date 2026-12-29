import { beforeEach, describe, expect, it, vi } from 'vitest';
import { projectDatasetGalleryCharacter } from '@daoyuan/data/artifacts';
import { loadCharacterDataset } from '@daoyuan/data/server/catalog';
import { characterAffiliations } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { createCatalogReader } from '@/shared/catalog/reader';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { workshopCharacter, workshopImage, TEMPLATE_PACKAGE_ID } from '@/shared/testing/workshop-datasets';
import {
  projectGalleryCharacter,
  projectWorkshopGalleryCharacter,
} from './gallery-data';

const { getGalleryCharacters, readWeekly } = vi.hoisted(() => ({
  getGalleryCharacters: vi.fn(),
  readWeekly: vi.fn(),
}));

vi.mock('@/platform/catalog', () => ({ wikiCatalog: { getGalleryCharacters } }));
vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('@/platform/applause/runtime', () => ({
  getApplauseRankingServices: () => ({ rankingSnapshots: { readWeekly } }),
}));

const catalog = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

const character = {
  id: 2,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  description: '玉灵宫圣女',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '男',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  rawText: '空明幻体可穿透上古结界。',
  images: [{
      theme: 'default',
      tags: [],
      url: 'portrait.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'portrait.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'winter',
      tags: ['WIKI-2026-W33'],
      url: 'portrait-second.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'portrait-second.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'female',
      tags: [],
      url: 'female.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'female.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'special',
      tags: [],
      url: 'special.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'special.og.jpg',
        width: 512,
        height: 768,
      },
    }, {
      theme: 'special',
      tags: [],
      url: 'special-second.webp',
      width: 1024,
      height: 1536,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
      og: {
        url: 'special-second.og.jpg',
        width: 512,
        height: 768,
      },
    }],
} satisfies CharacterRecord;

describe('Gallery data projection', () => {
  beforeEach(() => {
    vi.resetModules();
    getGalleryCharacters.mockReset().mockImplementation(catalog.getGalleryCharacters);
    readWeekly.mockReset();
  });

  it('serializes only fields consumed by the interactive Gallery', () => {
    const projected = projectGalleryCharacter(projectDatasetGalleryCharacter(character));
    const serialized = JSON.stringify(projected);

    expect(projected).toMatchObject({
      id: 2,
      entryId: 'wiki:2',
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      affiliation: '玉灵宫',
      gender: '男',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      portrait: {
        url: 'portrait.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      femalePortrait: {
        url: 'female.webp',
        width: 1024,
        height: 1536,
      },
      specialPortrait: {
        url: 'special.webp',
        width: 1024,
        height: 1536,
      },
      cardSummary: '玉灵宫圣女',
    });
    // Only a reader who opted in sees a variant, so none carries its placeholder.
    expect(projected.femalePortrait).not.toHaveProperty('blurDataURL');
    expect(projected.specialPortrait).not.toHaveProperty('blurDataURL');
    expect(projected).not.toHaveProperty('searchText');
    // The affiliation text names the record's only faction.
    expect(projected).not.toHaveProperty('affiliations');
    expect(serialized).not.toContain('空明幻体可穿透上古结界');
    expect(serialized).not.toContain('sourceComment');
    expect(serialized).not.toContain('portrait.og.jpg');
    expect(serialized).not.toContain('female.og.jpg');
    expect(serialized).not.toContain('portrait-second.webp');
    expect(serialized).not.toContain('special.og.jpg');
    expect(serialized).not.toContain('special-second.webp');
    expect(serialized).not.toContain('rawText');
    expect(serialized).not.toContain('searchText');
    expect(serialized).not.toContain('"description"');
  });

  it('keeps the factions a record lists beyond its affiliation text', () => {
    const listed = { ...character, affiliation: '玉灵宫', affiliations: ['玉灵宫', '天剑宗'] };
    const reordered = { ...character, affiliation: '天剑宗、玉灵宫', affiliations: ['玉灵宫', '天剑宗'] };

    expect(projectDatasetGalleryCharacter(listed).affiliations).toEqual(['玉灵宫', '天剑宗']);
    expect(projectDatasetGalleryCharacter(reordered).affiliations).toEqual(['玉灵宫', '天剑宗']);
  });

  it('filters every version\'s characters by the same factions as their records', async () => {
    for (const version of PUBLISHED_VERSION_KEYS) {
      for (const record of (await loadCharacterDataset(generatedCatalogSource, version)).characters) {
        expect(characterAffiliations(projectDatasetGalleryCharacter(record))).toEqual(characterAffiliations(record));
      }
    }
  });

  it('projects a Workshop character with the package\'s world', () => {
    const lin = workshopCharacter({ index: 1, title: 'Lin', summary: 'A swordswoman.', images: [workshopImage('nai', 1)] });
    const summary = {
      id: lin.id,
      packageId: TEMPLATE_PACKAGE_ID,
      title: 'Lin',
      summary: 'A swordswoman.',
      image: lin.images[0]!,
      facets: { gender: '女', world: '云海', realm: '金丹后期', realmTier: '金丹期', affiliation: '蜀山剑门、天剑宗' },
      extras: { 'Spirit root': 'Fire' },
    };

    expect(projectWorkshopGalleryCharacter(summary)).toEqual({
      entryId: lin.id,
      packageId: TEMPLATE_PACKAGE_ID,
      name: 'Lin',
      aliases: [],
      affiliation: '蜀山剑门、天剑宗',
      gender: '女',
      world: '云海',
      realm: '金丹后期',
      realmTier: '金丹期',
      portrait: {
        url: lin.images[0]!.url,
        width: lin.images[0]!.width,
        height: lin.images[0]!.height,
        blurDataURL: lin.images[0]!.blurDataURL,
      },
      cardSummary: 'A swordswoman.',
    });
    expect(projectWorkshopGalleryCharacter({ id: lin.id, packageId: TEMPLATE_PACKAGE_ID, title: 'Lin', summary: '' }))
      .toMatchObject({ affiliation: '', gender: '未知', world: '未知', realm: '', realmTier: '未知' });
  });

  it('renders an unavailable featured Top N instead of failing when the featured row fails', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    readWeekly.mockRejectedValue(new Error('Applause read failed'));
    const { loadVersionGalleryData } = await import('./gallery-data');
    const data = await loadVersionGalleryData('v51');

    expect(data.source).toEqual({ kind: 'builtin', version: 'v51' });
    expect(data.characters.length).toBeGreaterThan(0);
    expect(data.featuredTop).toEqual({ state: 'unavailable' });
    expect(warnings).toHaveBeenCalledOnce();
  });

  it('reads the current dataset on every render, so a failed read is retried, and preserves the featured row', async () => {
    const failure = new Error('Dataset unavailable');
    getGalleryCharacters.mockRejectedValueOnce(failure);
    const [featured, other] = ACTIVE_APPLAUSE_CHARACTERS;
    getGalleryCharacters.mockResolvedValue([projectDatasetGalleryCharacter({ ...character, id: featured.characterId })]);
    readWeekly.mockResolvedValue({ characters: [
      { characterId: featured.characterId, week: 4 },
      { characterId: other.characterId, week: 100 },
    ] });
    const { loadVersionGalleryData } = await import('./gallery-data');

    await expect(loadVersionGalleryData('v51')).rejects.toBe(failure);
    await loadVersionGalleryData('v51');
    const data = await loadVersionGalleryData('v51');

    expect(getGalleryCharacters).toHaveBeenCalledTimes(3);
    expect(data.featuredTop).toMatchObject({
      state: 'ready', source: 'previous',
      characters: [{ characterId: featured.characterId, week: 4 }],
    });
  });
});
