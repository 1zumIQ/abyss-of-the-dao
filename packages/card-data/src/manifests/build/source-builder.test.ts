import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  projectWorkshopDymodRegexObservableV1,
  projectWorkshopDymodWorldbookObservableV1,
} from '@daoyuan/rules/tavern-projection';
import { workshopTavernObservableHashPayloadV1 } from '@daoyuan/domain/tavern';
import { catalogDataPath } from '@daoyuan/data/paths';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import {
  cardManifestEnvelopeSchemaV2,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import {
  CardManifestSourceCoverageError,
  CardManifestSourceMappingError,
  buildCardManifestFromSource,
  buildCardManifestV2FromSource,
  type CardManifestSourcePlan,
  type CardManifestSourcePlanV2,
} from './source-builder';
import { V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE } from './testing/v52-partial-source-plan.fixture';

function worldbookSource(
  overrides: Readonly<Record<string, unknown>> = {},
) {
  return {
    id: 227,
    keys: [],
    secondary_keys: [],
    comment: '[mvu_update]',
    content: 'protocol',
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
    legacyNull: null,
    ...overrides,
  };
}

function regexSource(
  overrides: Readonly<Record<string, unknown>> = {},
) {
  return {
    id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
    scriptName: 'MVU状态栏',
    disabled: true,
    runOnEdit: false,
    findRegex: '/<statusbar>/g',
    trimStrings: [],
    replaceString: '<main />',
    placement: [1, 2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: true,
    ...overrides,
  };
}

const fullSourceFixture = {
  data: {
    name: '《道渊》v5.2',
    character_book: {
      entries: [worldbookSource()],
    },
    extensions: {
      regex_scripts: [regexSource()],
    },
  },
};

const fullSourcePlan: CardManifestSourcePlan = {
  coreVersion: '5.2.0',
  source: {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
  },
  components: [
    {
      id: 'daoyuan.core',
      displayName: 'daoyuan.core',
      description: '',
      required: true,
      memberEntryIds: [],
      dependencies: {},
      conflicts: {},
    },
    {
      id: 'daoyuan.worldbook.core',
      displayName: 'daoyuan.worldbook.core',
      description: '',
      required: false,
      memberEntryIds: ['daoyuan.worldbook.mvu_update'],
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
    },
    {
      id: 'daoyuan.regex.core',
      displayName: 'daoyuan.regex.core',
      description: '',
      required: false,
      memberEntryIds: ['daoyuan.regex.mvu_statusbar'],
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
    },
  ],
  entries: [
    {
      entryId: 'daoyuan.worldbook.mvu_update',
      kind: 'worldbook',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'worldbook',
        sourceId: 227,
        sourceName: '[mvu_update]',
      },
    },
    {
      entryId: 'daoyuan.regex.mvu_statusbar',
      kind: 'regex',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'regex',
        sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        sourceName: 'MVU状态栏',
      },
    },
  ],
};

describe('CardManifest source builder', () => {
  it('requires a reviewed identity for an unnamed Worldbook with content', () => {
    const source = structuredClone(fullSourceFixture);
    source.data.character_book.entries.push(worldbookSource({
      id: 76,
      comment: '',
      constant: false,
    }));

    expect(() => buildCardManifestFromSource(source, fullSourcePlan))
      .toThrow(CardManifestSourceCoverageError);
  });

  it('derives exact bindings and default states only with full source coverage', () => {
    const built = buildCardManifestFromSource(fullSourceFixture, fullSourcePlan);

    expect(built.data.source).toEqual({
      catalogVersion: 'v52',
      formalName: '《道渊》v5.2',
      aliases: [],
      contentHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    });
    expect(built.data.entries).toEqual([
      expect.objectContaining({
        entryId: 'daoyuan.worldbook.mvu_update',
        defaultEnabled: true,
        sourceBinding: expect.objectContaining({
          sourceType: 'worldbook',
          sourceId: 227,
          sourceName: '[mvu_update]',
          contentHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          tavernObservableHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        }),
      }),
      expect.objectContaining({
        entryId: 'daoyuan.regex.mvu_statusbar',
        defaultEnabled: false,
        sourceBinding: expect.objectContaining({
          sourceType: 'regex',
          sourceName: 'MVU状态栏',
          contentHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          tavernObservableHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        }),
      }),
    ]);
  });

  it('projects only reviewed aliases in deterministic binary order', () => {
    const built = buildCardManifestFromSource(fullSourceFixture, {
      ...fullSourcePlan,
      source: {
        ...fullSourcePlan.source,
        aliases: ['\uE000', '\u{10000}', 'beta', 'Alpha'],
      },
    });

    expect(built.data.source.aliases).toEqual([
      'Alpha',
      'beta',
      '\u{10000}',
      '\uE000',
    ]);
    expect(() => buildCardManifestFromSource(fullSourceFixture, {
      ...fullSourcePlan,
      source: {
        ...fullSourcePlan.source,
        aliases: ['duplicate', 'duplicate'],
      },
    })).toThrow();
  });

  it('fails closed when generation has an external edge but no package inventory', () => {
    const planWithExternalDependency = {
      ...fullSourcePlan,
      components: fullSourcePlan.components.map((component) => (
        component.id === 'daoyuan.regex.core'
          ? {
              ...component,
              dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
            }
          : component
      )),
    };

    expect(() => buildCardManifestFromSource(
      fullSourceFixture,
      planWithExternalDependency,
    )).toThrow('Unknown dependency target dlc:daoyuan.bridge');
  });

  it('hashes the full loose source record with JCS rather than a known-field projection', () => {
    const baseline = buildCardManifestFromSource(fullSourceFixture, fullSourcePlan);
    const baselineEntries = baseline.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );
    const changedObservableField = structuredClone(fullSourceFixture);
    changedObservableField.data.character_book.entries[0]!.content = 'changed protocol';
    const changedUnobservableField = structuredClone(fullSourceFixture);
    Object.assign(changedUnobservableField.data.character_book.entries[0]!, {
      legacyNote: 'changed legacy value',
    });
    const reorderedFields = structuredClone(fullSourceFixture);
    const originalEntry = reorderedFields.data.character_book.entries[0]!;
    reorderedFields.data.character_book.entries[0] = Object.fromEntries(
      Object.entries(originalEntry).reverse(),
    ) as typeof originalEntry;

    const originalHash = baselineEntries[0]!.sourceBinding.contentHash;
    const originalObservableHash =
      baselineEntries[0]!.sourceBinding.tavernObservableHash;
    const originalSourceHash = baseline.data.source.contentHash;
    const changedObservable = buildCardManifestFromSource(
      changedObservableField,
      fullSourcePlan,
    );
    const changedUnobservable = buildCardManifestFromSource(
      changedUnobservableField,
      fullSourcePlan,
    );
    const reordered = buildCardManifestFromSource(
      reorderedFields,
      fullSourcePlan,
    );
    const changedObservableEntries = changedObservable.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );
    const changedUnobservableEntries = changedUnobservable.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );
    const reorderedEntries = reordered.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );

    expect(changedObservableEntries[0]!.sourceBinding.contentHash)
      .not.toBe(originalHash);
    expect(changedObservableEntries[0]!.sourceBinding.tavernObservableHash)
      .not.toBe(originalObservableHash);
    expect(changedObservable.data.source.contentHash).not.toBe(originalSourceHash);
    expect(changedUnobservableEntries[0]!.sourceBinding.contentHash)
      .not.toBe(originalHash);
    expect(changedUnobservableEntries[0]!.sourceBinding.tavernObservableHash)
      .toBe(originalObservableHash);
    expect(reorderedEntries[0]!.sourceBinding.contentHash).toBe(originalHash);
    expect(reordered.data.source.contentHash).toBe(originalSourceHash);
  });

  it('rejects malformed Unicode hidden in loose legacy source fields', () => {
    const malformedSource = structuredClone(fullSourceFixture);
    Object.assign(malformedSource.data.character_book.entries[0]!, {
      legacyNote: 'bad\uD800',
    });

    expect(() => buildCardManifestFromSource(
      malformedSource,
      fullSourcePlan,
    )).toThrow(CardManifestSourceMappingError);
  });

  it('emits entries in source order and rejects reversed component membership', () => {
    const source = structuredClone(fullSourceFixture);
    source.data.character_book.entries.push(worldbookSource({
      id: 228,
      comment: '[second]',
      enabled: false,
      content: 'second',
    }));
    const secondMapping = {
      entryId: 'daoyuan.worldbook.second',
      kind: 'worldbook',
      provenance: 'source-backed',
      sourceLocator: {
        sourceType: 'worldbook',
        sourceId: 228,
        sourceName: '[second]',
      },
    } as const;
    const orderedPlan = {
      ...fullSourcePlan,
      components: fullSourcePlan.components.map((component) => (
        component.id === 'daoyuan.worldbook.core'
          ? {
              ...component,
              memberEntryIds: [
                'daoyuan.worldbook.mvu_update',
                'daoyuan.worldbook.second',
              ],
            }
          : component
      )),
      // Deliberately reverse the authoring plan. Emission follows source order.
      entries: [secondMapping, ...fullSourcePlan.entries],
    } satisfies CardManifestSourcePlan;
    const built = buildCardManifestFromSource(source, orderedPlan);
    const reversedMembership = {
      ...orderedPlan,
      components: orderedPlan.components.map((component) => (
        component.id === 'daoyuan.worldbook.core'
          ? {
              ...component,
              memberEntryIds: [
                'daoyuan.worldbook.second',
                'daoyuan.worldbook.mvu_update',
              ],
            }
          : component
      )),
    } satisfies CardManifestSourcePlan;

    expect(built.data.entries.map((entry) => entry.entryId)).toEqual([
      'daoyuan.worldbook.mvu_update',
      'daoyuan.worldbook.second',
      'daoyuan.regex.mvu_statusbar',
    ]);
    expect(() => buildCardManifestFromSource(source, reversedMembership)).toThrow(
      'member order does not follow source worldbook order',
    );
  });

  it('reports the exact current v52 mapping gap and refuses to publish it', () => {
    const source = JSON.parse(fs.readFileSync(
      catalogDataPath('data/cards/5.2.0/source.json'),
      'utf8',
    )) as unknown;
    expect(() => buildCardManifestFromSource(
      source,
      V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE,
    )).toThrow(expect.objectContaining({
      code: 'INCOMPLETE_CARD_MANIFEST_SOURCE_COVERAGE',
      coverage: expect.objectContaining({
        sourceWorldbookCount: 307,
        sourceRegexCount: 17,
        mappedWorldbookCount: 2,
        mappedRegexCount: 1,
        unmappedWorldbooks: expect.objectContaining({ length: 305 }),
        unmappedRegex: expect.objectContaining({ length: 16 }),
      }),
    }));
  });

  it('matches the three documented v52 locators and checked-in content hashes', () => {
    const source = JSON.parse(fs.readFileSync(
      catalogDataPath('data/cards/5.2.0/source.json'),
      'utf8',
    )) as unknown;
    const partialSource = source as {
      data: {
        name: string;
        character_book: { entries: Array<Record<string, unknown>> };
        extensions: { regex_scripts: Array<Record<string, unknown>> };
      };
    };
    const selectedWorldbooks = partialSource.data.character_book.entries.filter((entry) => (
      entry.id === 227 || entry.id === 293
    ));
    const selectedRegex = partialSource.data.extensions.regex_scripts.filter((entry) => (
      entry.id === '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb'
    ));
    const selectedSource = {
      data: {
        name: partialSource.data.name,
        character_book: { entries: selectedWorldbooks },
        extensions: { regex_scripts: selectedRegex },
      },
    };
    const built = buildCardManifestFromSource(
      selectedSource,
      V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE,
    );

    const sourceEntries = built.data.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );
    expect(sourceEntries.map(({ sourceBinding }) => sourceBinding.contentHash)).toEqual([
      'sha256:05400ead5763d7cac363c1f92582a3ec001789f42cf72b935ae32ee1dacfa7ca',
      'sha256:8d590313e5690b3e427fbf41787d0ff6caa9c1348b6a491919429c2a099c2c21',
      'sha256:513152a92ed218861741906bf331cf405a371eeb014940f9bf691fc2b24dfc37',
    ]);
    expect(sourceEntries.map(
      ({ sourceBinding }) => sourceBinding.tavernObservableHash,
    )).toEqual([
      'sha256:87bbdb62b17751ed9520598f2bbcabcca0e8b1831d86894b56ae759c1c0129f3',
      'sha256:5891a8004bac0957edd30b9d44e088befa1431e9b9bc67d747aa402b277a0862',
      'sha256:ca2eb47b5c8a03acf2aefa5462093a0b21dbd54da426806a1e0d0162e53e4e0b',
    ]);
  });

  it('preserves real v52 probability and dual Regex destinations in observable identity', () => {
    const source = JSON.parse(fs.readFileSync(
      catalogDataPath('data/cards/5.2.0/source.json'),
      'utf8',
    )) as {
      data: {
        character_book: { entries: Array<Record<string, unknown>> };
        extensions: { regex_scripts: Array<Record<string, unknown>> };
      };
    };
    const worldbook = source.data.character_book.entries.find(
      ({ id }) => id === 227,
    );
    const regex = source.data.extensions.regex_scripts.find(
      ({ id }) => id === 'dc051ce0-419e-4a05-a39a-7a47855720b8',
    );

    expect(projectWorkshopDymodWorldbookObservableV1(worldbook))
      .toMatchObject({
        kind: 'worldbook',
        content: { probability: 100 },
      });
    expect(projectWorkshopDymodRegexObservableV1(regex)).toMatchObject({
      kind: 'regex',
      content: {
        destination: { display: true, prompt: true },
      },
    });
  });

  it('rejects fuzzy name matching and a source card for another core', () => {
    const renamedSource = structuredClone(fullSourceFixture);
    renamedSource.data.character_book.entries[0]!.comment = '[mvu_update] changed';
    const wrongCoreSource = structuredClone(fullSourceFixture);
    wrongCoreSource.data.name = '《道渊》v5.1';

    expect(() => buildCardManifestFromSource(
      renamedSource,
      fullSourcePlan,
    )).toThrow(CardManifestSourceMappingError);
    expect(() => buildCardManifestFromSource(
      wrongCoreSource,
      fullSourcePlan,
    )).toThrow(
      'Source card name is "《道渊》v5.1", not reviewed formal name "《道渊》v5.2"',
    );
  });
});

describe('built-in recursion delay fingerprints', () => {
  const entryId = 'daoyuan.worldbook.妖族人物_袁琪';

  function readSourceWorldbook(coreVersion: string, id: number) {
    const source = JSON.parse(fs.readFileSync(
      catalogDataPath(`data/cards/${coreVersion}/source.json`),
      'utf8',
    )) as { data: { character_book: { entries: Array<Record<string, unknown>> } } };
    const entry = source.data.character_book.entries.find((candidate) => candidate.id === id);
    if (entry === undefined) throw new Error(`Missing ${coreVersion} Worldbook ${id}`);
    return entry;
  }

  function withRecursionDelay(entry: Record<string, unknown>, value: unknown) {
    return {
      ...entry,
      extensions: {
        ...(entry.extensions as Record<string, unknown>),
        delay_until_recursion: value,
      },
    };
  }

  function observableHash(entry: unknown): string {
    const canonical = canonicalizeJson(workshopTavernObservableHashPayloadV1(
      projectWorkshopDymodWorldbookObservableV1(entry),
    ));
    return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
  }

  it.each(['5.4.0', '5.4.2'] as const)(
    'pins %s UID 95 boolean delay to its published Tavern observable hash',
    async (coreVersion) => {
      const entry = readSourceWorldbook(coreVersion, 95);
      const manifest = await loadPublishedCardManifest(coreVersion);
      const published = manifest.entries.find((candidate) => candidate.entryId === entryId);

      expect(entry.extensions).toMatchObject({ delay_until_recursion: true });
      expect(projectWorkshopDymodWorldbookObservableV1(entry)).toMatchObject({
        content: { recursion: { delayUntil: 1 } },
      });
      expect(published?.provenance === 'source-backed' && published.sourceBinding)
        .toMatchObject({
          sourceId: 95,
          tavernObservableHash: observableHash(entry),
        });
    },
  );

  it('pins the shipped 5.4.2 fingerprint to the recursion delay setting alone', () => {
    const entry = readSourceWorldbook('5.4.2', 95);
    const shipped = 'sha256:0a43252d316fc57934194bebcc09b379136c75a253a0917d21a2d4926d744ea2';

    expect(observableHash(entry)).toBe(shipped);
    // Tavern Helper's read/write conversion persists the boolean as false.
    expect(observableHash(withRecursionDelay(entry, false))).not.toBe(shipped);
    expect(observableHash(withRecursionDelay(entry, 2))).not.toBe(shipped);
  });
});

// A core without character pools: the eight pool targets are not part of
// this fixture.
const v51SourceFixture = {
  data: { ...fullSourceFixture.data, name: '《道渊》v5.1' },
};
const v51SourcePlan: CardManifestSourcePlan = {
  ...fullSourcePlan,
  coreVersion: '5.1.0',
  source: { catalogVersion: 'v51', formalName: '《道渊》v5.1', aliases: [] },
};

const fullSourcePlanV2: CardManifestSourcePlanV2 = {
  coreVersion: v51SourcePlan.coreVersion,
  source: v51SourcePlan.source,
  entryGroups: [
    {
      id: 'daoyuan.worldbook.core.mvu',
      displayName: 'MVU',
      description: 'MVU protocol',
      memberEntryIds: ['daoyuan.worldbook.mvu_update', 'daoyuan.regex.mvu_statusbar'],
    },
    {
      id: 'daoyuan.regex.core.mvu.statusbar',
      displayName: 'Status bar',
      description: '',
      memberEntryIds: ['daoyuan.regex.mvu_statusbar'],
    },
  ],
  entries: fullSourcePlan.entries.filter(
    (entry): entry is CardManifestSourcePlanV2['entries'][number] => entry.provenance === 'source-backed',
  ),
};

describe('single-core CardManifest source builder', () => {
  it('builds the v1 entries as core-owned entries with Entry Groups and no components', async () => {
    const v1 = buildCardManifestFromSource(v51SourceFixture, v51SourcePlan);
    const v2 = buildCardManifestV2FromSource(v51SourceFixture, fullSourcePlanV2);

    expect(cardManifestEnvelopeSchemaV2.parse(v2)).toEqual(v2);
    expect(v2).toEqual({
      schemaVersion: 2,
      data: {
        coreVersion: '5.1.0',
        source: v1.data.source,
        entries: v1.data.entries,
        entryGroups: fullSourcePlanV2.entryGroups,
      },
    });
    expect(Object.keys(v2.data)).not.toContain('components');
    // One entry may be listed by several groups; it keeps one switch.
    expect(v2.data.entryGroups.filter(({ memberEntryIds }) => (
      memberEntryIds.includes('daoyuan.regex.mvu_statusbar')
    ))).toHaveLength(2);
    // The hash names the envelope as published, schema version included.
    expect(await computeCardManifestHash(v2)).not.toBe(await computeCardManifestHash(v1));
  });

  it('keeps the coverage rule and rejects generated entries', () => {
    const uncovered = structuredClone(v51SourceFixture);
    uncovered.data.extensions.regex_scripts.push(regexSource({
      id: '6b1f3a0e-5d2c-4b7a-9e8f-0a1b2c3d4e5f',
      scriptName: 'Unreviewed',
    }));
    expect(() => buildCardManifestV2FromSource(uncovered, fullSourcePlanV2))
      .toThrow(CardManifestSourceCoverageError);

    expect(() => buildCardManifestV2FromSource(v51SourceFixture, {
      ...fullSourcePlanV2,
      entries: [
        ...fullSourcePlanV2.entries,
        {
          entryId: 'daoyuan.regex.mvu_statusbar.workshop',
          kind: 'regex',
          provenance: 'build-generated',
          derivedFromEntryId: 'daoyuan.regex.mvu_statusbar',
          tavernRegex: buildCardManifestFromSource(v51SourceFixture, v51SourcePlan).data.entries
            .flatMap((entry) => (entry.kind === 'regex' && entry.provenance === 'source-backed' && entry.tavernRegex
              ? [entry.tavernRegex]
              : []))[0],
        },
      ],
    })).toThrow();
  });

  it('rejects Entry Groups that name unknown entries, the core, or members out of source order', () => {
    const withGroups = (entryGroups: CardManifestSourcePlanV2['entryGroups']) => () => (
      buildCardManifestV2FromSource(v51SourceFixture, { ...fullSourcePlanV2, entryGroups })
    );
    const [first] = fullSourcePlanV2.entryGroups;

    expect(withGroups([{ ...first!, memberEntryIds: ['daoyuan.worldbook.unknown'] }])).toThrow();
    expect(withGroups([{ ...first!, id: 'daoyuan.core' }])).toThrow();
    const twoWorldbooks = structuredClone(v51SourceFixture);
    twoWorldbooks.data.character_book.entries.push(worldbookSource({ id: 228, comment: 'second' }));
    expect(() => buildCardManifestV2FromSource(twoWorldbooks, {
      ...fullSourcePlanV2,
      entries: [
        ...fullSourcePlanV2.entries,
        {
          entryId: 'daoyuan.worldbook.second',
          kind: 'worldbook',
          provenance: 'source-backed',
          sourceLocator: { sourceType: 'worldbook', sourceId: 228, sourceName: 'second' },
        },
      ],
      entryGroups: [{
        ...first!,
        memberEntryIds: ['daoyuan.worldbook.second', 'daoyuan.worldbook.mvu_update'],
      }],
    })).toThrow('member order does not follow source worldbook order');
  });
});
