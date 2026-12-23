import { describe, expect, it } from 'vitest';

import { createQuickCharacterDraft } from '@daoyuan/editor/domain/quick-character';
import { authoringDraftDataSchema, type AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';

import { permitsQuickCharacterUpdate } from './quick-character-policy';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abd';
const asset = {
  label: '立绘', path: 'assets/portrait.webp', blobId: `sha256:${'a'.repeat(64)}`,
  source: {
    kind: 'draft_private' as const,
    privateObjectId: '01890d57-02d8-7cc1-98a1-123456789abe',
    blobId: `sha256:${'a'.repeat(64)}`,
  },
};
function draft() {
  return authoringDraftDataSchema.parse(createQuickCharacterDraft('白雪', {
    entryId: () => entryId, regexId: () => { throw new Error('No regex identity needed'); },
  }));
}
function character(value: AuthoringDraftData) {
  const entry = value.entries[entryId]!;
  if (entry.type !== 'character' || entry.operation !== 'add') throw new Error('Expected character addition');
  return entry.content;
}

describe('quick character write policy', () => {
  it('permits administrator relation maintenance while retaining single-character constraints', () => {
    const current = draft();
    const proposed = structuredClone(current);
    proposed.dependencies = { 'daoyuan.core': '^5.3.0' };
    proposed.conflicts = { 'dlc:daoyuan.snow': '*' };
    expect(permitsQuickCharacterUpdate(current, proposed, true)).toBe(true);
    character(proposed).worldbook.constant = true;
    expect(permitsQuickCharacterUpdate(current, proposed, true)).toBe(false);
  });

  it('permits visible fields and the two-stage image upload and reference flow', () => {
    const current = draft();
    const proposed = structuredClone(current);
    proposed.version = '1.1.0';
    proposed.displayName = '另一个标题';
    proposed.summary = '角色介绍';
    character(proposed).displayName = '霜月';
    character(proposed).worldbook.keys = ['霜月', '白雪'];
    character(proposed).worldbook.content = '角色正文';
    proposed.assets[assetId] = asset;
    expect(permitsQuickCharacterUpdate(current, proposed)).toBe(true);
    const referenced = structuredClone(proposed);
    character(referenced).images = [{ assetId, theme: '默认', tags: [] }];
    expect(permitsQuickCharacterUpdate(proposed, referenced)).toBe(true);
  });

  it.each<[string, (value: AuthoringDraftData) => void]>([
    ['Tavern activation', (value) => { character(value).worldbook.constant = true; }],
    ['Tavern position', (value) => { character(value).worldbook.extensions.position = 0; }],
    ['recursion', (value) => { character(value).worldbook.extensions.prevent_recursion = false; }],
    ['secondary keys', (value) => { character(value).worldbook.secondary_keys = ['隐藏关键字']; }],
    ['dependencies', (value) => { value.dependencies = { 'daoyuan.core': '*' }; }],
    ['conflicts', (value) => { value.conflicts = { 'daoyuan.core': '*' }; }],
    ['README', (value) => { value.readme = '隐藏文档'; }],
    ['styles', (value) => { value.styles['assets/theme.css'] = 'body {}'; }],
    ['tags', (value) => { value.tags = ['story']; }],
    ['opening ordering', (value) => { value.ordering.openingPresetOrder = [entryId]; }],
    ['cover', (value) => { value.assets[assetId] = { ...asset, path: 'assets/cover.webp' }; }],
  ])('rejects hidden %s changes', (_label, change) => {
    const current = draft();
    const proposed = structuredClone(current);
    change(proposed);
    expect(permitsQuickCharacterUpdate(current, proposed)).toBe(false);
  });
});
