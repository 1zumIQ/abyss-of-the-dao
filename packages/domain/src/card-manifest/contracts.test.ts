import { describe, expect, it } from 'vitest';

import {
  CARD_SOURCE_TYPES,
  CARD_COMPONENT_DESCRIPTION_MAX_LENGTH,
  CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH,
  CARD_MANIFEST_SCHEMA_VERSION,
  cardManifestCodec,
  cardComponentIdSchema,
  cardSourceDescriptorSchemaV1,
  builtinEntryIdSchema,
  managedEntryDefinitionSchemaV1,
  regexSourceBindingSchemaV1,
  sourceBindingSchemaV1,
  worldbookSourceBindingSchemaV1,
} from '@daoyuan/domain/card-manifest';
import {
  CARD_SOURCE_NAME_MAX_LENGTH,
} from '@daoyuan/content/versioning/card-identity';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

describe('CardManifest v1 contracts', () => {
  it('names each source type with one binding, in manifest entry order', () => {
    expect(sourceBindingSchemaV1.options.map((option) => option.shape.sourceType.value))
      .toEqual(CARD_SOURCE_TYPES);
  });

  it('keeps SourceBinding locator fields exact and rejects future additions', () => {
    const worldbookBinding = {
      sourceType: 'worldbook',
      sourceId: 227,
      sourceName: '[mvu_update]',
      contentHash: `sha256:${'a'.repeat(64)}`,
    } as const;
    const regexBinding = {
      sourceType: 'regex',
      sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
      sourceName: 'MVU状态栏',
      contentHash: `sha256:${'b'.repeat(64)}`,
    } as const;

    expect(worldbookSourceBindingSchemaV1.parse(worldbookBinding)).toEqual(worldbookBinding);
    expect(regexSourceBindingSchemaV1.parse(regexBinding)).toEqual(regexBinding);
    expect(worldbookSourceBindingSchemaV1.safeParse({
      ...worldbookBinding,
      sourceIndex: 226,
    }).success).toBe(false);
    expect(regexSourceBindingSchemaV1.safeParse({
      ...regexBinding,
      originalDisabled: false,
    }).success).toBe(false);
  });

  it('accepts Unicode pairs and rejects lone surrogates in normalized text', () => {
    const binding = {
      sourceType: 'worldbook',
      sourceId: 227,
      sourceName: '指南针 \uD83E\uDDED',
      contentHash: `sha256:${'a'.repeat(64)}`,
    } as const;

    expect(worldbookSourceBindingSchemaV1.safeParse(binding).success).toBe(true);
    expect(worldbookSourceBindingSchemaV1.safeParse({
      ...binding,
      sourceName: 'lone high \uD800',
    }).success).toBe(false);
    expect(worldbookSourceBindingSchemaV1.safeParse({
      ...binding,
      sourceName: 'lone low \uDC00',
    }).success).toBe(false);
  });

  it('bounds every CardManifest value consumed by configuration presentation', () => {
    const manifest = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
    const component = manifest.components[0]!;
    const entry = manifest.entries.find(
      (candidate) => candidate.kind === 'worldbook'
        && candidate.provenance === 'source-backed',
    )!;

    for (const [field, maxLength] of [
      ['displayName', CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH],
      ['description', CARD_COMPONENT_DESCRIPTION_MAX_LENGTH],
    ] as const) {
      expect(cardManifestCodec.safeDecode({
        schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
        data: {
          ...manifest,
          components: [{ ...component, [field]: 'x'.repeat(maxLength + 1) }, ...manifest.components.slice(1)],
        },
      }).success).toBe(false);
    }
    expect(managedEntryDefinitionSchemaV1.safeParse({
      ...entry,
      sourceBinding: {
        ...entry.sourceBinding,
        sourceName: 'x'.repeat(CARD_SOURCE_NAME_MAX_LENGTH),
      },
    }).success).toBe(true);
    expect(managedEntryDefinitionSchemaV1.safeParse({
      ...entry,
      sourceBinding: {
        ...entry.sourceBinding,
        sourceName: 'x'.repeat(CARD_SOURCE_NAME_MAX_LENGTH + 1),
      },
    }).success).toBe(false);
  });

  it('keeps the source descriptor exact with canonical unique aliases', () => {
    const source = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.source;

    expect(cardSourceDescriptorSchemaV1.parse(source)).toEqual(source);
    expect(cardSourceDescriptorSchemaV1.safeParse({
      ...source,
      importedAt: '2026-07-18T00:00:00.000Z',
    }).success).toBe(false);
    for (const [aliases, expected] of [
      [['Alias A', 'Alias B'], true],
      [['Alias B', 'Alias A'], false],
      [['Alias A', 'Alias A'], false],
      [['\u{10000}', '\uE000'], true],
      [['\uE000', '\u{10000}'], false],
      [[source.formalName], false],
      [['x'.repeat(CARD_SOURCE_NAME_MAX_LENGTH + 1)], false],
      [['bad\uD800'], false],
    ] as const) {
      expect(cardSourceDescriptorSchemaV1.safeParse({ ...source, aliases }).success).toBe(expected);
    }
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      data: {
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
        source: { ...source, catalogVersion: 'v51' },
      },
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      data: {
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
        source: { ...source, formalName: '《道渊》v5.1' },
      },
    }).success).toBe(true);
  });

  it('requires entry kind, stable ID namespace, and source type to agree', () => {
    const contentHash = `sha256:${'c'.repeat(64)}`;

    const entry = {
      entryId: 'daoyuan.character.桃幽',
      kind: 'character',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 293,
        sourceName: '人物详情：桃幽',
        contentHash,
      },
    };
    expect(managedEntryDefinitionSchemaV1.safeParse(entry).success).toBe(true);
    expect(managedEntryDefinitionSchemaV1.safeParse({
      ...entry,
      entryId: 'daoyuan.regex.桃幽',
    }).success).toBe(false);
    expect(managedEntryDefinitionSchemaV1.safeParse({
      ...entry,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        sourceName: 'MVU状态栏',
        contentHash,
      },
    }).success).toBe(false);
  });

  it('rejects duplicate ownership and non-root required components', () => {
    const manifest = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
    const duplicateOwner = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.worldbook.core'
          ? {
              ...component,
              memberEntryIds: ['daoyuan.worldbook.mvu_update'],
            }
          : component
      )),
    };
    const requiredExtension = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.桃花灼灼'
          ? { ...component, required: true }
          : component
      )),
    };

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: duplicateOwner,
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: requiredExtension,
    }).success).toBe(false);
  });

  it('gives each source locator exactly one stable entry identity', () => {
    const manifest = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
    const duplicateSourceEntry = {
      ...manifest.entries[0]!,
      entryId: 'daoyuan.worldbook.mvu_update_alias',
    } as const;
    const duplicated = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.worldbook.core.mvu'
          ? {
              ...component,
              memberEntryIds: [
                ...component.memberEntryIds,
                duplicateSourceEntry.entryId,
              ],
            }
          : component
      )),
      entries: [...manifest.entries, duplicateSourceEntry],
    };

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: duplicated,
    }).success).toBe(false);
  });

  it('requires a dependency-free root and leaves graph completeness to the catalog', () => {
    const manifest = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
    for (const [id, dependencies, expected] of [
      ['daoyuan.core', { 'dlc:daoyuan.bridge': '^1.0.0' }, false],
      ['daoyuan.聚宝乾坤', { 'dlc:daoyuan.bridge': '^1.0.0' }, true],
      ['daoyuan.聚宝乾坤', {}, true],
    ] as const) {
      expect(cardManifestCodec.safeDecode({
        schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
        data: {
          ...manifest,
          components: manifest.components.map((component) => (
            component.id === id ? { ...component, dependencies } : component
          )),
        },
      }).success).toBe(expected);
    }
  });

  it('requires stable IDs to use NFC normalization', () => {
    const decomposedHangul = '가'.normalize('NFD');

    expect(cardComponentIdSchema.safeParse(`daoyuan.${decomposedHangul}`).success).toBe(false);
    expect(builtinEntryIdSchema.safeParse(
      `daoyuan.worldbook.${decomposedHangul}`,
    ).success).toBe(false);
  });

  it('rejects CardComponent dependency cycles even when a node also reaches core', () => {
    const manifest = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
    const cyclic = {
      ...manifest,
      components: manifest.components.map((component) => {
        if (component.id === 'daoyuan.worldbook.core') {
          return {
            ...component,
            dependencies: {
              'daoyuan.core': '>=4.9.0 <6.0.0',
              'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0',
            },
          };
        }
        if (component.id === 'daoyuan.worldbook.core.mvu') {
          return {
            ...component,
            dependencies: {
              'daoyuan.core': '>=4.9.0 <6.0.0',
              'daoyuan.worldbook.core': '>=4.9.0 <6.0.0',
            },
          };
        }
        return component;
      }),
    };

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: cyclic,
    }).success).toBe(false);
  });
});
