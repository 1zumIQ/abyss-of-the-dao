import { describe, expect, expectTypeOf, it } from 'vitest';
import type { WorkshopAuthoringProvision } from '@daoyuan/app-manifest/provisions';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import { workshopAuthoring } from './provision';

describe('CLI native authoring', () => {
  it('restates exactly the entry kinds Domain names in the App manifest contract', () => {
    // The App manifest cannot depend on Domain: every deployed App, Wiki included, depends on it.
    expectTypeOf<Parameters<WorkshopAuthoringProvision['prepareConversion']>[1]>()
      .toEqualTypeOf<WorkshopEntityEntryKind>();
    expectTypeOf<ReturnType<WorkshopAuthoringProvision['prepareImport']>['resources'][number]['resourceKind']>()
      .toEqualTypeOf<WorkshopEntryResourceKind>();
  });

  it('preserves a disabled Character Script and its executable content', () => {
    const content = 'import "https://example.com/native.js";\n$("<div>中文</div>");';
    const preview = workshopAuthoring.prepareImport({
      text: JSON.stringify({ type: 'script', id: 'host-only', name: 'Native', content, enabled: false, info: '', data: {}, button: { enabled: false, buttons: [] } }),
      existingEntries: [],
    });
    expect(preview.canImport).toBe(true);
    expect(JSON.parse(preview.resources[0]!.nativeJson)).toMatchObject({ type: 'script', content, name: 'Native', enabled: false });
  });

  it('routes Regex content to uploads and Worldbook content to inline entries', () => {
    const regex = workshopAuthoring.prepareImport({ text: JSON.stringify({ scriptName: 'Regex', findRegex: 'x', replaceString: 'y' }), existingEntries: [] });
    expect(regex.resources[0]?.resourceKind).toBe('regex');
    expect(JSON.parse(regex.resources[0]!.nativeJson)).toMatchObject({ scriptName: 'Regex', findRegex: 'x', replaceString: 'y' });
    const worldbook = workshopAuthoring.prepareImport({ text: JSON.stringify({ entries: { 0: { uid: 0, comment: 'Lore', content: 'Native lore' } } }), existingEntries: [] });
    expect(worldbook.entries).toMatchObject([{ type: 'worldbook', sourceId: 0, content: { worldbook: { content: 'Native lore' } } }]);
    expect(worldbook.resources).toEqual([]);
  });

  it('uses the CLI revision instead of a revision embedded in the section file', () => {
    expect(workshopAuthoring.prepareUpdate('relations', { dependencies: { 'daoyuan.core': '=5.5.4' }, conflicts: {}, expectedRevision: 99 }, 3))
      .toMatchObject({ data: { expectedRevision: 3, dependencies: { 'daoyuan.core': '=5.5.4' } } });
  });

  it('previews Character conversion with Editor name defaults while preserving authored fields', () => {
    const content = {
      displayName: '雪', images: [],
      worldbook: { ...createDymodTestWorldbook(), keys: ['winter', 'winter'], enabled: false },
    };
    const converted = {
      type: 'character', operation: 'add', content: { ...content, worldbook: { ...content.worldbook, keys: ['winter', '雪'] } },
    };
    expect(workshopAuthoring.prepareConversion({ type: 'worldbook', content }, 'character')).toEqual(converted);
    expect(workshopAuthoring.prepareConversion({ type: 'worldbook', operation: 'add', content }, 'character')).toEqual(converted);
  });
});
