import { describe, expect, it } from 'vitest';

import { buildCardManifestPresentationFromSource } from './presentation-builder';
import {
  CardManifestSourceMappingError,
  buildCardManifestFromSource,
  type CardManifestSourcePlan,
} from './source-builder';

const source = {
  data: {
    name: '《道渊》v5.2',
    character_book: {
      entries: [{
        id: 227,
        comment: '[mvu_update]',
        enabled: true,
        content: '  protocol\ntext  ',
      }],
    },
    extensions: {
      regex_scripts: [{
        id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        scriptName: 'MVU状态栏',
        disabled: false,
        findRegex: '<state>',
        replaceString: '<main>preview</main>',
      }],
    },
  },
};

const plan: CardManifestSourcePlan = {
  coreVersion: '5.2.0',
  source: {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
  },
  components: [{
    id: 'daoyuan.core',
    displayName: '道渊核心',
    description: '',
    required: true,
    memberEntryIds: [],
    dependencies: {},
    conflicts: {},
  }, {
    id: 'daoyuan.worldbook.core',
    displayName: '基础世界书',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.worldbook.mvu_update'],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
  }, {
    id: 'daoyuan.regex.core',
    displayName: '基础正则',
    description: '',
    required: false,
    memberEntryIds: ['daoyuan.regex.mvu_statusbar'],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
  }],
  entries: [{
    entryId: 'daoyuan.worldbook.mvu_update',
    kind: 'worldbook',
    sourceLocator: {
      sourceType: 'worldbook',
      sourceId: 227,
      sourceName: '[mvu_update]',
    },
  }, {
    entryId: 'daoyuan.regex.mvu_statusbar',
    kind: 'regex',
    sourceLocator: {
      sourceType: 'regex',
      sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
      sourceName: 'MVU状态栏',
    },
  }],
};

describe('CardManifest presentation builder', () => {
  it('derives previews from the exact source records bound by the manifest', () => {
    const manifest = buildCardManifestFromSource(source, plan);
    const presentation = buildCardManifestPresentationFromSource(source, manifest);

    expect(presentation.data).toEqual({
      coreVersion: '5.2.0',
      sourceContentHash: manifest.data.source.contentHash,
      entries: [{
        entryId: 'daoyuan.worldbook.mvu_update',
        sourceBinding: manifest.data.entries[0]!.sourceBinding,
        managementPath: 'source.json#data.character_book.entries[id=227]',
        safePreview: 'protocol text',
      }, {
        entryId: 'daoyuan.regex.mvu_statusbar',
        sourceBinding: manifest.data.entries[1]!.sourceBinding,
        managementPath: expect.stringContaining(
          '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        ),
        safePreview: '<state> → <main>preview</main>',
      }],
    });
  });

  it('rejects source content that is no longer the immutable manifest source', () => {
    const manifest = buildCardManifestFromSource(source, plan);
    const changed = structuredClone(source);
    changed.data.character_book.entries[0]!.content = 'changed';

    expect(() => buildCardManifestPresentationFromSource(changed, manifest))
      .toThrow(CardManifestSourceMappingError);
  });
});
