import { describe, expect, it } from 'vitest';

import {
  CARD_COMPONENT_DESCRIPTION_MAX_LENGTH,
  CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH,
  CARD_MANIFEST_SCHEMA_VERSION,
  CARD_SOURCE_NAME_MAX_LENGTH,
  cardManifestCodec,
  cardComponentIdSchema,
  cardSourceDescriptorSchemaV2,
  builtinEntryIdSchema,
  managedEntryDefinitionSchemaV1,
  regexSourceBindingSchemaV1,
  worldbookSourceBindingSchemaV1,
} from './contracts';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

function legacyV1Fixture() {
  const source = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.source;
  return {
    schemaVersion: 1 as const,
    data: {
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
      source: {
        catalogVersion: source.catalogVersion,
        cardName: source.formalName,
        contentHash: source.contentHash,
      },
    },
  };
}

describe('CardManifest V2 contracts', () => {
  it('migrates V1, writes only V2, and fails closed on additions or future versions', () => {
    const decoded = cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);

    expect(decoded.schemaVersion).toBe(CARD_MANIFEST_SCHEMA_VERSION);
    expect(decoded.data.coreVersion).toBe('5.2.0');
    expect(cardManifestCodec.decode(legacyV1Fixture())).toEqual(decoded);
    expect(cardManifestCodec.encode(decoded.data)).toEqual(decoded);
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      extension: true,
      data: {
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
        extension: true,
      },
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      data: {
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
        source: {
          ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.source,
          extension: true,
        },
      },
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION + 1,
      data: decoded.data,
    }).success).toBe(false);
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
    const entry = manifest.entries[0]!;

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: {
        ...manifest,
        components: [{
          ...component,
          displayName: 'x'.repeat(CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH + 1),
        }, ...manifest.components.slice(1)],
      },
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: {
        ...manifest,
        components: [{
          ...component,
          description: 'x'.repeat(CARD_COMPONENT_DESCRIPTION_MAX_LENGTH + 1),
        }, ...manifest.components.slice(1)],
      },
    }).success).toBe(false);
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

  it('keeps the V2 source descriptor exact with canonical unique aliases', () => {
    const source = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.source;

    expect(cardSourceDescriptorSchemaV2.parse(source)).toEqual(source);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      importedAt: '2026-07-18T00:00:00.000Z',
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['Alias A', 'Alias B'],
    }).success).toBe(true);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['Alias B', 'Alias A'],
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['Alias A', 'Alias A'],
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['\u{10000}', '\uE000'],
    }).success).toBe(true);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['\uE000', '\u{10000}'],
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: [source.formalName],
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['x'.repeat(CARD_SOURCE_NAME_MAX_LENGTH + 1)],
    }).success).toBe(false);
    expect(cardSourceDescriptorSchemaV2.safeParse({
      ...source,
      aliases: ['bad\uD800'],
    }).success).toBe(false);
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

    expect(managedEntryDefinitionSchemaV1.safeParse({
      entryId: 'daoyuan.character.桃幽',
      kind: 'character',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 293,
        sourceName: '人物详情：桃幽',
        contentHash,
      },
    }).success).toBe(true);
    expect(managedEntryDefinitionSchemaV1.safeParse({
      entryId: 'daoyuan.regex.桃幽',
      kind: 'character',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 293,
        sourceName: '人物详情：桃幽',
        contentHash,
      },
    }).success).toBe(false);
    expect(managedEntryDefinitionSchemaV1.safeParse({
      entryId: 'daoyuan.character.桃幽',
      kind: 'character',
      defaultEnabled: true,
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
    const rootWithDependency = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.core'
          ? {
              ...component,
              dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
            }
          : component
      )),
    };
    const externalPackagePath = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.聚宝乾坤'
          ? {
              ...component,
              dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
            }
          : component
      )),
    };
    const deadInternalComponent = {
      ...manifest,
      components: manifest.components.map((component) => (
        component.id === 'daoyuan.聚宝乾坤'
          ? { ...component, dependencies: {} }
          : component
      )),
    };

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: rootWithDependency,
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: externalPackagePath,
    }).success).toBe(true);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: deadInternalComponent,
    }).success).toBe(true);
  });

  it('requires stable IDs to use NFC normalization', () => {
    const decomposedHangul = '가'.normalize('NFD');

    expect(decomposedHangul.normalize('NFC')).not.toBe(decomposedHangul);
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
        return component;
      }),
    };

    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
      data: cyclic,
    }).success).toBe(false);
  });
});
