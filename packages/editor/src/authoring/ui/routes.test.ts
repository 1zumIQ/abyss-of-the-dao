import { describe, expect, it } from 'vitest';

import { editorSectionFromPathname, getEditorSectionGroups, validationLocatorPath } from './routes';

describe('validationLocatorPath', () => {
  const draftId = '019f7920-0000-7000-8000-000000000001';

  it('selects an exact entry and JSON pointer', () => {
    expect(validationLocatorPath(draftId, {
      area: 'entries',
      target: { kind: 'entry', entryId: 'entry_019f7920-0000-7000-8000-000000000002' },
      pointer: '/content/extensions/depth',
    })).toBe(`/workshop/drafts/${draftId}/entries?entry=entry_019f7920-0000-7000-8000-000000000002&focus=%2Fcontent%2Fextensions%2Fdepth`);
  });

  it('routes style text positions through the assets workspace', () => {
    expect(validationLocatorPath(draftId, {
      area: 'styles',
      target: { kind: 'file', path: 'assets/theme.css' },
      textRange: { start: { line: 7, column: 4 }, end: { line: 7, column: 9 } },
    })).toBe(`/workshop/drafts/${draftId}/assets?style=assets%2Ftheme.css&line=7&column=4`);
  });

  it('focuses source editors for file-level parse findings without a range', () => {
    expect(validationLocatorPath(draftId, {
      area: 'styles',
      target: { kind: 'file', path: 'assets/theme.css' },
    })).toBe(`/workshop/drafts/${draftId}/assets?style=assets%2Ftheme.css&line=1&column=1`);
    expect(validationLocatorPath(draftId, {
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
    })).toBe(`/workshop/drafts/${draftId}/readme?line=1&column=1`);
  });

  it('selects a stable asset instead of a path or blob identity', () => {
    expect(validationLocatorPath(draftId, {
      area: 'assets',
      target: { kind: 'asset', assetId: 'asset_019f7920-0000-7000-8000-000000000003' },
      pointer: '/path',
    })).toBe(`/workshop/drafts/${draftId}/assets?asset=asset_019f7920-0000-7000-8000-000000000003&focus=%2Fpath`);
  });

  it('selects an exact opening preset and preserves its field pointer', () => {
    const entryId = 'entry_019f7920-0000-7000-8000-000000000004';
    const pointer = `/openingPresets/${entryId}/values/protagonist/name`;
    expect(validationLocatorPath(draftId, { area: 'package', target: { kind: 'package' }, pointer }))
      .toBe(`/workshop/drafts/${draftId}/opening-presets?preset=${entryId}&focus=${encodeURIComponent(pointer)}`);
  });

  it('preserves README one-based line and column coordinates', () => {
    expect(validationLocatorPath(draftId, {
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
      textRange: { start: { line: 12, column: 2 }, end: { line: 12, column: 8 } },
    })).toBe(`/workshop/drafts/${draftId}/readme?line=12&column=2`);
  });

  it('selects an exact dependency declaration without exposing internal identity', () => {
    expect(validationLocatorPath(draftId, {
      area: 'relations',
      target: {
        kind: 'relation',
        relation: 'dependency',
        targetId: 'mod:example/tools',
      },
    })).toBe(`/workshop/drafts/${draftId}/relations?relation=dependency&target=mod%3Aexample%2Ftools`);
  });

  it.each([
    ['/dependencies', 'relations'],
    ['/assets', 'assets'],
    ['/entries', 'entries'],
    ['/ordering/worldbookOrder', 'entries'],
    ['/ordering/regexOrder', 'entries'],
    ['/ordering/styleOrder', 'assets'],
    ['/openingPresets', 'opening-presets'],
    ['/ordering/openingPresetOrder', 'opening-presets'],
  ] as const)('routes package pointer %s to its owning editor section', (pointer, section) => {
    expect(validationLocatorPath(draftId, {
      area: 'package',
      target: { kind: 'package' },
      pointer,
    })).toBe(`/workshop/drafts/${draftId}/${section}?focus=${encodeURIComponent(pointer)}`);
  });
});

describe('editorSectionFromPathname', () => {
  it('resolves known sections and fails closed to basic for an unknown draft suffix', () => {
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/release').id).toBe('release');
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/unknown').id).toBe('basic');
  });
});

describe('getEditorSectionGroups', () => {
  function navigation(...args: Parameters<typeof getEditorSectionGroups>) {
    return getEditorSectionGroups(...args).map(({ key, label, sections }) => ({
      key, label, sections: sections.map(({ id, label: sectionLabel }) => [id, sectionLabel]),
    }));
  }

  it('groups every full-draft section in each locale', () => {
    expect(navigation('en', 'full')).toEqual([
      { key: 'content', label: 'Content', sections: [
        ['basic', 'Basic information'],
        ['entries', 'Content entries'],
        ['opening-presets', 'Opening presets'],
        ['readme', 'README'],
      ] },
      { key: 'assets', label: 'Assets', sections: [['assets', 'Images and styles']] },
      { key: 'publish', label: 'Publish', sections: [
        ['relations', 'Dependencies and conflicts'],
        ['release', 'Versions and submission'],
      ] },
    ]);
    expect(navigation('zh', 'full')).toEqual([
      { key: 'content', label: '内容', sections: [
        ['basic', '基本信息'],
        ['entries', '内容条目'],
        ['opening-presets', '开局预设'],
        ['readme', 'README'],
      ] },
      { key: 'assets', label: '资源', sections: [['assets', '图片与样式']] },
      { key: 'publish', label: '发布', sections: [
        ['relations', '依赖与冲突'],
        ['release', '版本与提交'],
      ] },
    ]);
  });

  it('shows only the character editor and submission for a single-character draft', () => {
    expect(navigation('en', 'single_character')).toEqual([
      { key: 'create', label: 'Create', sections: [
        ['basic', 'Character content'],
        ['release', 'Versions and submission'],
      ] },
    ]);
    expect(navigation('zh', 'single_character')).toEqual([
      { key: 'create', label: '创作', sections: [
        ['basic', '角色内容'],
        ['release', '版本与提交'],
      ] },
    ]);
  });

  it('adds only the relations section for admins on a single-character draft', () => {
    expect(navigation('en', 'single_character', true)).toEqual([
      { key: 'create', label: 'Create', sections: [
        ['basic', 'Character content'],
        ['relations', 'Dependencies and conflicts'],
        ['release', 'Versions and submission'],
      ] },
    ]);
    expect(navigation('zh', 'single_character', true)[0]?.sections).toContainEqual([
      'relations', '依赖与冲突',
    ]);
  });
});
