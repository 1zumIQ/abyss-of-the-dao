import { describe, expect, it } from 'vitest';

import { diffCardSources, summarizeCardSourceDiff } from './source-diff';

function source(overrides: Readonly<{ entries?: unknown[]; regex?: unknown[]; scripts?: unknown[]; name?: string }> = {}) {
  return {
    data: {
      name: overrides.name ?? 'card',
      character_book: { entries: overrides.entries ?? [] },
      extensions: { regex_scripts: overrides.regex ?? [], tavern_helper: { scripts: overrides.scripts ?? [] } },
    },
  };
}

describe('diffCardSources', () => {
  it('reports Worldbook, Regex, source script and field changes by stable key', () => {
    const before = source({
      entries: [
        { id: 1, comment: '战斗', content: 'a', order: 1 },
        { id: 2, comment: '回忆', content: 'b', order: 2 },
        { id: 3, comment: '保留', content: 'c', order: 3 },
      ],
      regex: [
        { id: 'a0', scriptName: '状态栏', findRegex: 'x', replaceString: 'y' },
        { id: 'b0', scriptName: '注入', findRegex: 'p', replaceString: 'q' },
      ],
      scripts: [{ name: 'loader', content: 'v1' }, { name: 'old', content: '' }],
    });
    const after = source({
      name: 'card 2',
      entries: [
        { id: 2, comment: '[mvu_plot]回忆', content: 'b', order: 2 },
        { id: 3, comment: '保留', content: 'c2', order: 4 },
        { id: 4, comment: '新增', content: 'd', order: 5 },
      ],
      regex: [
        { id: 'a1', scriptName: '状态栏', findRegex: 'x', replaceString: 'y' },
        { id: 'b0', scriptName: '注入', findRegex: 'p', replaceString: 'q2' },
      ],
      scripts: [{ name: 'loader', content: 'v2' }, { name: 'new', content: '' }],
    });

    const diff = diffCardSources(before, after);
    expect(diff.worldbook).toEqual({
      added: [{ id: 4, name: '新增' }],
      removed: [{ id: 1, name: '战斗' }],
      renamed: [{ id: 2, name: '[mvu_plot]回忆', previousName: '回忆' }],
      contentChanged: [{ id: 3, name: '保留' }],
      settingsChanged: [{ id: 3, name: '保留', fields: ['order'] }],
    });
    expect(diff.regex.rotated).toEqual([{ name: '状态栏', previousId: 'a0', id: 'a1' }]);
    expect(diff.regex.contentChanged).toEqual([{ id: 'b0', name: '注入' }]);
    expect(diff.sourceScripts).toEqual({ added: ['new'], removed: ['old'], changed: ['loader'] });
    expect(diff.fields).toEqual(['data.name']);
    expect(summarizeCardSourceDiff(diff).worldbook).toEqual({ added: 1, removed: 1, renamed: 1, contentChanged: 1, settingsChanged: 1 });
  });

  it('finds nothing between identical sources', () => {
    const value = source({ entries: [{ id: 1, comment: 'a', content: 'b' }] });
    const summary = summarizeCardSourceDiff(diffCardSources(value, structuredClone(value)));
    expect(Object.values(summary.worldbook).every((count) => count === 0)).toBe(true);
    expect(summary.fields).toEqual([]);
  });
});
