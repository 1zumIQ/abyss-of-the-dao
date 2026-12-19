import { describe, expect, it } from 'vitest';

import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';

import { wikiSourceEntry, wikiSourceMaterialHash } from './source';

const ID = '019b1022-8a8e-7a86-96e8-000000000001';

function release(content: Readonly<Record<string, unknown>>): ReleaseDocument {
  return {
    entries: {
      [`entry_${ID}`]: {
        type: 'worldbook',
        content: { displayName: '青云宗', worldbook: { keys: ['青云'], content: '原文' }, images: [], ...content },
      },
    },
  } as unknown as ReleaseDocument;
}

function material(document: ReleaseDocument): string {
  const entry = wikiSourceEntry(document, `entry_${ID}`);
  if (entry === null) throw new Error('The fixture entry has no Wiki source');
  return wikiSourceMaterialHash(entry);
}

describe('wikiSourceMaterialHash', () => {
  it('stays the same when only the entry\'s images change', () => {
    const image = { url: 'https://content.example/a.webp', theme: 'default', tags: [] };
    expect(material(release({ images: [image] }))).toBe(material(release({})));
  });

  it.each([
    ['text', { worldbook: { keys: ['青云'], content: '新的原文' } }],
    ['keys', { worldbook: { keys: ['青云', '宗门'], content: '原文' } }],
    ['name', { displayName: '青云门' }],
  ])('changes with the entry\'s %s', (_field, content) => {
    expect(material(release(content))).not.toBe(material(release({})));
  });
});

describe('wikiSourceEntry', () => {
  it('has no source for a replacement, which has no Wiki document of its own', () => {
    const document = {
      entries: {
        [`entry_${ID}`]: {
          type: 'character',
          operation: 'replace',
          target: { packageId: 'daoyuan.core', entryId: 'daoyuan.character.example' },
          patch: [{ op: 'replace', path: '/worldbook/content', value: '新的原文' }],
        },
      },
    } as unknown as ReleaseDocument;
    expect(wikiSourceEntry(document, `entry_${ID}`)).toBeNull();
  });

  it('reads an addition that states its operation', () => {
    const document = release({});
    const entry = document.entries[`entry_${ID}`]!;
    const added = { entries: { [`entry_${ID}`]: { ...entry, operation: 'add' } } } as unknown as ReleaseDocument;
    expect(wikiSourceEntry(added, `entry_${ID}`)).toMatchObject({ name: '青云宗', text: '原文' });
  });
});
