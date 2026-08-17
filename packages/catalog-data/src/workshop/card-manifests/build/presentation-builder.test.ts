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
        keys: [],
        secondary_keys: [],
        comment: '[mvu_update]',
        content: '  protocol\ntext  ',
        constant: true,
        selective: false,
        insertion_order: 100,
        enabled: true,
        position: 'after_char',
        use_regex: true,
        extensions: {
          position: 4,
          exclude_recursion: false,
          display_index: 0,
          probability: 100,
          useProbability: true,
          depth: 4,
          selectiveLogic: 0,
          outlet_name: '',
          group: '',
          group_override: false,
          group_weight: 100,
          prevent_recursion: false,
          delay_until_recursion: false,
          scan_depth: null,
          match_whole_words: null,
          use_group_scoring: false,
          case_sensitive: null,
          automation_id: '',
          role: 0,
          vectorized: false,
          sticky: null,
          cooldown: null,
          delay: null,
          match_persona_description: false,
          match_character_description: false,
          match_character_personality: false,
          match_character_depth_prompt: false,
          match_scenario: false,
          match_creator_notes: false,
          triggers: [],
          ignore_budget: false,
        },
      }],
    },
    extensions: {
      regex_scripts: [{
        id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        scriptName: 'MVU状态栏',
        disabled: false,
        runOnEdit: false,
        findRegex: '<state>',
        trimStrings: [],
        replaceString: '<main>preview</main>',
        placement: [1],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: true,
        promptOnly: false,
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
    provenance: 'source-backed',
    sourceLocator: {
      sourceType: 'worldbook',
      sourceId: 227,
      sourceName: '[mvu_update]',
    },
  }, {
    entryId: 'daoyuan.regex.mvu_statusbar',
    kind: 'regex',
    provenance: 'source-backed',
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
    const sourceEntries = manifest.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );

    expect(presentation.data).toEqual({
      coreVersion: '5.2.0',
      sourceContentHash: manifest.data.source.contentHash,
      entries: [{
        entryId: 'daoyuan.worldbook.mvu_update',
        sourceBinding: sourceEntries[0]!.sourceBinding,
        managementPath: 'source.json#data.character_book.entries[id=227]',
        safePreview: 'protocol text',
      }, {
        entryId: 'daoyuan.regex.mvu_statusbar',
        sourceBinding: sourceEntries[1]!.sourceBinding,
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
