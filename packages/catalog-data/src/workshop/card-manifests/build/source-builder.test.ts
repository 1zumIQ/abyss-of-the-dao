import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import {
  CardManifestSourceCoverageError,
  CardManifestSourceMappingError,
  buildCardManifestFromSource,
  inspectCardManifestSourceCoverage,
  type CardManifestSourcePlan,
} from './source-builder';
import { V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE } from './testing/v52-partial-source-plan.fixture';

const fullSourceFixture = {
  data: {
    name: '《道渊》v5.2',
    character_book: {
      entries: [{
        id: 227,
        comment: '[mvu_update]',
        enabled: true,
        content: 'protocol',
        legacyNull: null,
      }],
    },
    extensions: {
      regex_scripts: [{
        id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        scriptName: 'MVU状态栏',
        disabled: true,
        replaceString: '<main />',
      }],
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
      sourceLocator: {
        sourceType: 'worldbook',
        sourceId: 227,
        sourceName: '[mvu_update]',
      },
    },
    {
      entryId: 'daoyuan.regex.mvu_statusbar',
      kind: 'regex',
      sourceLocator: {
        sourceType: 'regex',
        sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        sourceName: 'MVU状态栏',
      },
    },
  ],
};

describe('CardManifest source builder', () => {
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
        }),
      }),
      expect.objectContaining({
        entryId: 'daoyuan.regex.mvu_statusbar',
        defaultEnabled: false,
        sourceBinding: expect.objectContaining({
          sourceType: 'regex',
          sourceName: 'MVU状态栏',
          contentHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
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
    const changedUnknownField = structuredClone(fullSourceFixture);
    changedUnknownField.data.character_book.entries[0]!.content = 'changed protocol';
    const reorderedFields = structuredClone(fullSourceFixture);
    reorderedFields.data.character_book.entries[0] = {
      legacyNull: null,
      content: 'protocol',
      enabled: true,
      comment: '[mvu_update]',
      id: 227,
    };

    const originalHash = baseline.data.entries[0]!.sourceBinding.contentHash;
    const originalSourceHash = baseline.data.source.contentHash;
    const changedHash = buildCardManifestFromSource(
      changedUnknownField,
      fullSourcePlan,
    );
    const reordered = buildCardManifestFromSource(
      reorderedFields,
      fullSourcePlan,
    );

    expect(changedHash.data.entries[0]!.sourceBinding.contentHash).not.toBe(originalHash);
    expect(changedHash.data.source.contentHash).not.toBe(originalSourceHash);
    expect(reordered.data.entries[0]!.sourceBinding.contentHash).toBe(originalHash);
    expect(reordered.data.source.contentHash).toBe(originalSourceHash);
  });

  it('rejects malformed Unicode hidden in loose legacy source fields', () => {
    const malformedSource = structuredClone(fullSourceFixture);
    malformedSource.data.character_book.entries[0]!.content = 'bad\uD800';

    expect(() => buildCardManifestFromSource(
      malformedSource,
      fullSourcePlan,
    )).toThrow(CardManifestSourceMappingError);
  });

  it('emits entries in source order and rejects reversed component membership', () => {
    const source = structuredClone(fullSourceFixture);
    source.data.character_book.entries.push({
      id: 228,
      comment: '[second]',
      enabled: false,
      content: 'second',
      legacyNull: null,
    });
    const secondMapping = {
      entryId: 'daoyuan.worldbook.second',
      kind: 'worldbook',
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
      catalogDataPath('data/catalog/versions/v52/source.json'),
      'utf8',
    )) as unknown;
    const coverage = inspectCardManifestSourceCoverage(
      source,
      V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE,
    );

    expect(coverage).toMatchObject({
      sourceWorldbookCount: 307,
      sourceRegexCount: 17,
      mappedWorldbookCount: 2,
      mappedRegexCount: 1,
    });
    expect(coverage.unmappedWorldbooks).toHaveLength(305);
    expect(coverage.unmappedRegex).toHaveLength(16);
    expect(() => buildCardManifestFromSource(
      source,
      V52_PARTIAL_SOURCE_PLAN_TEST_FIXTURE,
    )).toThrow(CardManifestSourceCoverageError);
  });

  it('matches the three documented v52 locators and checked-in content hashes', () => {
    const source = JSON.parse(fs.readFileSync(
      catalogDataPath('data/catalog/versions/v52/source.json'),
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

    expect(built.data.entries.map(({ sourceBinding }) => sourceBinding.contentHash)).toEqual([
      'sha256:05400ead5763d7cac363c1f92582a3ec001789f42cf72b935ae32ee1dacfa7ca',
      'sha256:8d590313e5690b3e427fbf41787d0ff6caa9c1348b6a491919429c2a099c2c21',
      'sha256:513152a92ed218861741906bf331cf405a371eeb014940f9bf691fc2b24dfc37',
    ]);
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
