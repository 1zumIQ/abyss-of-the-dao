import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

import { draftScriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { scriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

import {
  observeTavernHelperScriptTreesV1,
  inspectTavernHelperScriptTreesV1,
  collectTavernHelperScriptIdsV1,
  omitTavernHelperScriptRuntimeStateV1,
  parseTavernHelperScriptExportV1,
  projectScriptEntryToObservedTavernHelperScriptV1,
  projectScriptEntryToTavernHelperScriptV1,
  readTavernHelperCharacterScriptCollectionV1,
} from './helper-script';

/** A script file as Tavern Helper exports it (ScriptItem.vue at cee1fb45). */
const exportedScriptJson = `{
  "type": "script",
  "enabled": true,
  "name": "回合计数",
  "id": "8f0b3c1e-6a43-4f3f-9b55-0c7f3f2b1a9d",
  "content": "eventOn('message_received', () => {});",
  "info": "Counts rounds",
  "button": { "enabled": true, "buttons": [{ "name": "重置", "visible": true }] },
  "data": { "rounds": 3, "labels": ["a", "b"], "nested": { "on": false } },
  "export_with": { "data": true, "button": true }
}`;

describe('Tavern Helper script import boundary', () => {
  it('reads an exported script and drops its host locator', () => {
    const parsed = parseTavernHelperScriptExportV1(JSON.parse(exportedScriptJson));
    expect(parsed).toEqual({
      success: true,
      script: {
        enabled: true,
        name: '回合计数',
        content: "eventOn('message_received', () => {});",
        info: 'Counts rounds',
        button: { enabled: true, buttons: [{ name: '重置', visible: true }] },
        data: { rounds: 3, labels: ['a', 'b'], nested: { on: false } },
        export_with: { data: true, button: true },
      },
    });
    if (!parsed.success) throw new Error('Expected a script');
    expect(parsed.script).not.toHaveProperty('id');
    expect(draftScriptEntrySchemaV1.parse(parsed.script)).toEqual(parsed.script);
  });

  it('applies the native defaults only to absent fields', () => {
    expect(parseTavernHelperScriptExportV1({ content: 'void 0;' })).toEqual({
      success: true,
      script: {
        enabled: false,
        name: '',
        content: 'void 0;',
        info: '',
        button: { enabled: true, buttons: [] },
        data: {},
        export_with: { data: true, button: true },
      },
    });
    expect(parseTavernHelperScriptExportV1({ button: {}, export_with: {} })).toMatchObject({
      success: true,
      script: { button: { enabled: true, buttons: [] }, export_with: { data: true, button: true } },
    });
  });

  it('rejects folders instead of flattening them and rejects other kinds', () => {
    expect(parseTavernHelperScriptExportV1({ type: 'folder', scripts: [{ type: 'script' }] }))
      .toEqual({ success: false, failure: { reason: 'folder', path: ['type'] } });
    expect(parseTavernHelperScriptExportV1({ type: 'regex' }))
      .toEqual({ success: false, failure: { reason: 'not-script', path: ['type'] } });
    expect(parseTavernHelperScriptExportV1([{ type: 'script' }]))
      .toEqual({ success: false, failure: { reason: 'not-script', path: [] } });
  });

  it('rejects present values the native reader would coerce or silently replace', () => {
    for (const [input, path] of [
      [{ name: 42 }, ['name']],
      [{ enabled: 'true' }, ['enabled']],
      [{ data: [] }, ['data']],
      [{ data: { score: Number.NaN } }, ['data']],
      [JSON.parse('{"data":{"__proto__":{"polluted":true}}}'), ['data']],
      [{ export_with: { data: 'yes' } }, ['export_with', 'data']],
      [{ button: { buttons: [{ name: 'Run' }] } }, ['button', 'buttons', 0, 'visible']],
    ] as const) {
      expect(parseTavernHelperScriptExportV1(input)).toEqual({
        success: false,
        failure: { reason: 'invalid-field', path },
      });
    }
  });
});

describe('Tavern Helper script host projection', () => {
  it('writes the released body with the planned switch and no locator', () => {
    const entry = scriptEntrySchemaV1.parse({
      name: '回合计数',
      enabled: false,
      content: 'void 0;',
      info: '',
      button: { enabled: false, buttons: [{ name: '重置', visible: false }] },
      data: { rounds: 1 },
      export_with: { data: false, button: true },
    });
    const projected = projectScriptEntryToTavernHelperScriptV1(entry, true);
    expect(projected).toEqual({ type: 'script', ...entry, enabled: true });
    expect(projected).not.toHaveProperty('id');
    expect(projectScriptEntryToTavernHelperScriptV1(entry, false).enabled).toBe(false);
  });
});

describe('Tavern Helper character collection observation', () => {
  // Each expectation was checked against JS-Slash-Runner's own `ScriptTree`
  // and `CharacterSettings` schemas at cee1fb45 under its zod 4.4.3.
  it('loads items the way Helper parses them', () => {
    expect(observeTavernHelperScriptTreesV1([
      { type: 'script', id: 'a' },
      {
        type: 'script', id: 5, name: 12, content: null, info: true, enabled: true,
        data: [1, 2], export_with: { data: 'x' }, extra: 1,
        button: { extra: 2, buttons: [{ name: 3, visible: false, extra: 3 }] },
      },
      { type: 'folder', id: 'f', icon: 'fa-solid fa-star', scripts: [{ id: 's' }, { type: 'script', id: 't' }] },
    ])).toEqual([
      {
        kind: 'script',
        script: {
          id: 'a', name: '', enabled: false, content: '', info: '',
          button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
        },
      },
      {
        kind: 'script',
        script: {
          id: '5', name: '12', enabled: true, content: 'null', info: 'true',
          button: { enabled: true, buttons: [{ name: '3', visible: false }] },
          data: {}, export_with: { data: true, button: true },
        },
      },
      { kind: 'folder', id: 'f', scriptIds: ['s', 't'] },
    ]);
    expect(observeTavernHelperScriptTreesV1([])).toEqual([]);
  });

  it('observes values cloned into the Helper script iframe realm', () => {
    // The owner bridge reads through a script iframe; the controller runs in the page.
    const crossRealm: unknown = runInNewContext(`[{
      type: 'script', id: 'a', name: 'Notes', enabled: true, content: 'c', info: '',
      button: { enabled: true, buttons: [{ name: 'Run', visible: true }] },
      data: { notes: ['keep'], nested: { count: 1 } }, export_with: { data: true, button: true },
    }]`);
    expect(observeTavernHelperScriptTreesV1(crossRealm)).toEqual([{
      kind: 'script',
      script: {
        id: 'a', name: 'Notes', enabled: true, content: 'c', info: '',
        button: { enabled: true, buttons: [{ name: 'Run', visible: true }] },
        data: { notes: ['keep'], nested: { count: 1 } }, export_with: { data: true, button: true },
      },
    }]);
  });

  it('keeps valid siblings before and after each invalid item', () => {
    for (const invalid of [
      { id: 'a' },
      { type: 'preset', id: 'a' },
      { type: 'script', id: 'a', enabled: 'yes' },
      { type: 'script', id: 'a', button: null },
      { type: 'script', id: 'a', button: { enabled: 'yes' } },
      { type: 'script', id: 'a', button: { buttons: [{ name: 'Run' }] } },
      { type: 'script', id: 'a', export_with: null },
      { type: 'folder', id: 'f', scripts: [{ type: 'folder', id: 'g' }] },
      // Helper's ID default is a fresh UUID on every load, not a locator.
      { type: 'script' },
    ]) {
      const report = inspectTavernHelperScriptTreesV1([
        { type: 'script', id: 'before' }, invalid, { type: 'script', id: 'after' },
      ])!;
      expect(report.trees.flatMap(item => item.kind === 'script' ? [item.script.id] : []))
        .toEqual(['before', 'after']);
      expect(report.unusableItems).toMatchObject([{ position: 2 }]);
    }
    expect(observeTavernHelperScriptTreesV1('scripts')).toBeNull();
  });

  it('identifies failed scripts and reserves raw IDs independently of parsing', () => {
    const bad = { type: 'script', id: 'bad', name: 'Broken tool',
      button: { buttons: [{ name: 'Run', visible: 'yes' }] } };
    const raw = [{ type: 'folder', id: 'folder', scripts: [{ id: 'before' }, bad, { id: 'after' }] }, bad];
    const report = inspectTavernHelperScriptTreesV1(raw)!;
    expect(report.trees).toEqual([{ kind: 'folder', id: 'folder', scriptIds: ['before', 'bad', 'after'] }]);
    expect(report.unusableItems).toEqual([
      { position: 1, id: 'bad', name: 'Broken tool', enabled: null },
      { position: 2, id: 'bad', name: 'Broken tool', enabled: null },
    ]);
    expect(collectTavernHelperScriptIdsV1(raw)).toEqual(['folder', 'before', 'bad', 'after', 'bad']);
  });

  it('omits only the state a running script rewrites through Helper', () => {
    const item = {
      type: 'script', id: 'a', name: 'n', enabled: true, content: 'c', info: 'i',
      button: { enabled: false, buttons: [{ name: 'b', visible: true }] },
      data: { x: 1 }, export_with: { data: true, button: false },
    };
    expect(omitTavernHelperScriptRuntimeStateV1(item)).toEqual({
      type: 'script', id: 'a', name: 'n', enabled: true, content: 'c',
      button: { enabled: false }, export_with: { data: true, button: false },
    });
    expect(omitTavernHelperScriptRuntimeStateV1({ type: 'folder', id: 'f', scripts: [item] }))
      .toEqual({ type: 'folder', id: 'f', scripts: [omitTavernHelperScriptRuntimeStateV1(item)] });
  });

  it('observes an installed release under its Ledger script ID', () => {
    const entry = scriptEntrySchemaV1.parse({
      name: 'n', enabled: true, content: 'c', info: '',
      button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
    });
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const observed = projectScriptEntryToObservedTavernHelperScriptV1(entry, id, false);
    expect(observeTavernHelperScriptTreesV1([{ type: 'script', ...observed }]))
      .toEqual([{ kind: 'script', script: observed }]);
    expect(observed).toMatchObject({ id, enabled: false });
  });
});

describe('Tavern Helper character settings field', () => {
  const scripts = [{ type: 'script', id: 'script-1' }];
  const read = (tavernHelper: unknown) => readTavernHelperCharacterScriptCollectionV1({
    world: '',
    tavern_helper: tavernHelper,
  });

  it('reads the collection the way Helper loads character settings', () => {
    expect(readTavernHelperCharacterScriptCollectionV1(undefined)).toEqual([]);
    expect(readTavernHelperCharacterScriptCollectionV1({ world: '' })).toEqual([]);
    expect(read({ variables: {} })).toEqual([]);
    expect(read({ scripts })).toBe(scripts);
    // Helper also reads a settings field stored as an entry list.
    expect(read([['scripts', scripts], ['variables', {}]])).toBe(scripts);
    // Once the current field exists, Helper ignores and deletes the old ones.
    expect(readTavernHelperCharacterScriptCollectionV1({
      tavern_helper: { scripts },
      TavernHelper_scripts: [{ id: 'old' }],
    })).toBe(scripts);
  });

  it('marks a collection Helper would not load as stored', () => {
    expect(read('scripts')).toBeNull();
    expect(read({ scripts: {} })).toBeNull();
    expect(read([1, 2])).toBeNull();
    // Helper first migrates scripts kept in its pre-`tavern_helper` fields.
    expect(readTavernHelperCharacterScriptCollectionV1({ TavernHelper_scripts: [] })).toBeNull();
    expect(readTavernHelperCharacterScriptCollectionV1({
      TavernHelper_characterScriptVariables: {},
    })).toBeNull();
  });
});
