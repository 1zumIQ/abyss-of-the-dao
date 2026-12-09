import { describe, expect, it, vi } from 'vitest';

import type { VersionKey } from '@daoyuan/content/versioning';

vi.mock('server-only', () => ({}));

import {
  createVersionAliases,
  resolveModalCharacterAvailability,
  type ModalCatalogIndexes,
  type PublishedDatasetIndex,
} from '@/features/modal/assets/projection';

type IndexCharacter = PublishedDatasetIndex['characters'][number];

function indexes(byVersion: Record<string, readonly Pick<IndexCharacter, 'id' | 'name' | 'aliases'>[]>): ModalCatalogIndexes {
  return new Map(Object.entries(byVersion).map(([version, characters]) => [
    version as VersionKey,
    { sourceVersion: version, characters } as unknown as PublishedDatasetIndex,
  ]));
}

describe('resolveModalCharacterAvailability', () => {
  it('names the versions where a name or an alias resolves to the character', () => {
    const catalog = indexes({
      v51: [{ id: 2, name: '林若悠', aliases: ['圣女'] }],
      v52: [{ id: 2, name: '林若悠', aliases: [] }, { id: 241, name: '魏喑', aliases: [] }],
    });
    expect(resolveModalCharacterAvailability(catalog, '林若悠'))
      .toEqual({ canonicalName: '林若悠', versions: ['v51', 'v52'], aliases: [] });
    expect(resolveModalCharacterAvailability(catalog, '圣女'))
      .toEqual({ canonicalName: '林若悠', versions: ['v51'], aliases: ['圣女'] });
    expect(resolveModalCharacterAvailability(catalog, '魏喑'))
      .toEqual({ canonicalName: '魏喑', versions: ['v52'], aliases: [] });
    expect(resolveModalCharacterAvailability(catalog, '无名')).toBeNull();
  });

  it('gives the aliases of the latest version with the character, as that version routes them', () => {
    const catalog = indexes({
      v51: [{ id: 3, name: '万璇玑', aliases: ['旧称'] }],
      v52: [{ id: 3, name: '万璇玑', aliases: ['万宝楼大小姐', '青衣', '万宝楼大小姐'] }, { id: 9, name: '青衣', aliases: [] }],
    });
    expect(resolveModalCharacterAvailability(catalog, '万璇玑')?.aliases).toEqual(['万宝楼大小姐']);
  });

  it('keeps a character apart from another one that a version gives the same alias', () => {
    const catalog = indexes({
      v51: [{ id: 7, name: '甲', aliases: ['青衣'] }],
      v52: [{ id: 7, name: '甲', aliases: [] }, { id: 9, name: '青衣', aliases: [] }],
    });
    expect(resolveModalCharacterAvailability(catalog, '青衣'))
      .toEqual({ canonicalName: '青衣', versions: ['v52'], aliases: [] });
    expect(resolveModalCharacterAvailability(catalog, '甲'))
      .toEqual({ canonicalName: '甲', versions: ['v51', 'v52'], aliases: [] });
  });
});

describe('createVersionAliases', () => {
  it('treats JavaScript prototype names as ordinary aliases', () => {
    const aliases = createVersionAliases([
      { name: '林若悠', aliases: ['toString', 'constructor', '__proto__'] },
    ]);

    expect(Object.keys(aliases)).toEqual(['toString', 'constructor', '__proto__']);
    expect(Object.hasOwn(aliases, '__proto__')).toBe(true);
    expect(aliases.__proto__).toBe('林若悠');
  });
});
