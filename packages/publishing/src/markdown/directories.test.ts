import type { DatasetFortuneIndex, DatasetIndex, DatasetLoreIndex } from '@daoyuan/data/artifacts';
import { describe, expect, it } from 'vitest';

import {
  renderFortuneCategory,
  renderFortuneDirectory,
  renderSiteDirectory,
  renderVersionDirectory,
  renderWorkshopDirectory,
} from './index';

const siteUrl = new URL('https://dao.example.com');
const PACK_A = 'dlc:daoyuan.template_character';
const PACK_B = 'mod:pub_v1_0123456789abcdef0123456789abcdef.sky_city';
const entry = (index: number) => `workshop:0198c0de-0000-7000-8000-00000000000${index}`;

const fortunes = [
  { id: 7, category: 'true', name: '真·天命', description: 'Fate favours them.' },
  { id: 3, category: 'jiuqi', name: 'Ember', spiritRoot: 'Fire', description: 'Embers follow.' },
  { id: 9, category: 'true', name: 'Second', description: 'Another one.' },
];
// The renderers read only these fields of the published indexes.
const catalog = {
  loadDatasetIndex: async () => ({ characters: [{ name: '林若悠' }, { name: 'A/B' }] }) as unknown as DatasetIndex,
  loadLoreIndex: async () => ({
    entries: [{ id: 1, category: '种族', title: '人/妖', keys: [] }],
  }) as unknown as DatasetLoreIndex,
  loadFortuneIndex: async () => ({
    categories: [
      { id: 'true', label: '真气运', count: 2 },
      { id: 'female', label: '女性向', count: 0 },
      { id: 'jiuqi', label: '玖柒伴生气运', count: 1 },
    ],
    fortunes,
  }) as unknown as DatasetFortuneIndex,
};
const workshop = {
  characters: {
    packages: [{ packageId: PACK_A, title: 'Shared title' }, { packageId: PACK_B, title: 'Shared title' }],
    characters: [
      { id: entry(1), packageId: PACK_A, title: 'Lin', summary: '' },
      { id: entry(2), packageId: PACK_B, title: 'Lin', summary: '' },
    ],
  },
  lore: {
    packages: [{ packageId: PACK_B, title: 'Shared title' }],
    lore: [{ id: entry(3), packageId: PACK_B, title: 'Sky City', aliases: [], category: 'Places' }],
  },
};

/** The part of a document below a heading or anchor, up to the next one of its kind. */
const between = (markdown: string, start: string, end: string) => markdown.split(start)[1]?.split(end)[0] ?? '';

describe('Markdown directories', () => {
  it('lists editions in the given order and marks the one the site opens', async () => {
    const { markdown } = await renderSiteDirectory({
      siteUrl, catalog, versions: ['v53', 'v52'], currentVersion: 'v52', workshop,
    });
    const editions = markdown.split('\n').filter((line) => /\/md\/v\d+\)/u.test(line));
    expect(editions.map((line) => /\/md\/(v\d+)\)/u.exec(line)?.[1])).toEqual(['v53', 'v52']);
    expect(editions.map((line) => line.includes('current edition'))).toEqual([false, true]);
    expect(editions[0]).toMatch(/characters: 2, Lore entries: 1, fortunes: 3$/u);
    expect(markdown).toMatch(/\/md\/vws\): packages: 2, characters: 2, Lore entries: 1$/mu);
  });

  it('names no community source for a catalog that publishes none', async () => {
    const { markdown } = await renderSiteDirectory({
      siteUrl, catalog, versions: ['v52'], currentVersion: 'v52', workshop: { characters: null, lore: null },
    });
    expect(markdown).not.toContain('vws');
  });

  it('offers fortunes only where an edition has them', async () => {
    const without = {
      ...catalog,
      loadFortuneIndex: async () => ({ categories: [], fortunes: [] }) as unknown as DatasetFortuneIndex,
    };
    expect((await renderVersionDirectory({ siteUrl, catalog, version: 'v52' })).markdown).toContain('/md/v52/fortunes)');
    expect((await renderVersionDirectory({ siteUrl, catalog: without, version: 'v52' })).markdown).not.toContain('fortunes');
  });

  it('shows every fortune once, in full, in its own category', async () => {
    const directory = (await renderFortuneDirectory({ siteUrl, catalog, version: 'v52' })).markdown;
    expect(directory.match(/\/md\/v52\/fortunes\/[a-z-]+/gu)).toEqual(['/md/v52/fortunes/true', '/md/v52/fortunes/jiuqi']);

    const seen: number[] = [];
    for (const category of ['true', 'jiuqi'] as const) {
      const document = await renderFortuneCategory({ siteUrl, catalog, version: 'v52', category });
      expect(document?.canonicalUrl).toBe('https://dao.example.com/v52/fortunes');
      for (const fortune of fortunes.filter((candidate) => candidate.category === category)) {
        expect(document?.markdown).toContain(`- Fortune ID: ${fortune.id}`);
        expect(document?.markdown).toContain(fortune.description);
        seen.push(fortune.id);
      }
    }
    expect(seen.sort()).toEqual(fortunes.map(({ id }) => id).sort());
    expect(await renderFortuneCategory({ siteUrl, catalog, version: 'v52', category: 'female' })).toBeNull();
  });

  it('groups community entries by package identity, so equal titles stay apart', () => {
    const { markdown } = renderWorkshopDirectory({ siteUrl, workshop });
    const first = between(markdown, `<a id="${PACK_A}"></a>`, '<a id=');
    const second = between(markdown, `<a id="${PACK_B}"></a>`, '## Navigation');
    expect(first.match(/\/md\/vws\/\S+(?=\))/gu)).toEqual(['/md/vws/characters/0198c0de-0000-7000-8000-000000000001']);
    expect(second.match(/\/md\/vws\/\S+(?=\))/gu)).toEqual([
      '/md/vws/characters/0198c0de-0000-7000-8000-000000000002',
      '/md/vws/lore/0198c0de-0000-7000-8000-000000000003',
    ]);
    expect(second).toContain('#### Places');
  });

  it('narrows a kind directory to its kind and its packages', () => {
    const { markdown } = renderWorkshopDirectory({ siteUrl, workshop, kind: 'lore' });
    expect(markdown).toContain('/md/vws/lore/0198c0de-0000-7000-8000-000000000003');
    expect(markdown).not.toContain('/md/vws/characters');
    expect(markdown).not.toContain(PACK_A);
  });
});
