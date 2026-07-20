import { describe, expect, it } from 'vitest';

import {
  CARD_COMPONENT_DESCRIPTION_MAX_LENGTH,
  CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH,
  CARD_SOURCE_NAME_MAX_LENGTH,
  type PublishedCardManifestPresentationSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  WORKSHOP_DESCRIPTION_MAX_LENGTH,
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';
import { workshopConfigurationPresentationNodeSchemaV1 } from '@/modules/configuration/domain';

import {
  bindBuiltinEntryPresentations,
  packageEntryPresentation,
} from './drizzle-presentation';

const cardManifestHash = `sha256:${'a'.repeat(64)}` as const;
const sourceContentHash = `sha256:${'b'.repeat(64)}` as const;
const entryContentHash = `sha256:${'c'.repeat(64)}` as const;

function fixtures(): Readonly<{
  card: PublishedCardManifestSnapshot;
  presentation: PublishedCardManifestPresentationSnapshot;
}> {
  const sourceBinding = {
    sourceType: 'worldbook' as const,
    sourceId: 227,
    sourceName: '[mvu_update]',
    contentHash: entryContentHash,
  };
  return {
    card: {
      cardManifestHash,
      manifest: {
        coreVersion: '5.2.0',
        source: {
          catalogVersion: 'v52',
          formalName: '《道渊》v5.2',
          aliases: [],
          contentHash: sourceContentHash,
        },
        components: [],
        entries: [{
          entryId: 'daoyuan.worldbook.mvu_update',
          kind: 'worldbook',
          defaultEnabled: true,
          sourceBinding,
        }],
      },
    },
    presentation: {
      cardManifestHash,
      presentation: {
        coreVersion: '5.2.0',
        sourceContentHash,
        entries: [{
          entryId: 'daoyuan.worldbook.mvu_update',
          sourceBinding,
          managementPath: 'source.json#data.character_book.entries[id=227]',
          safePreview: 'protocol',
        }],
      },
    },
  };
}

describe('Drizzle built-in CardManifest presentation binding', () => {
  it('keeps built-in and package display bounds compatible with one presentation DTO', () => {
    expect(CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH)
      .toBe(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);
    expect(CARD_COMPONENT_DESCRIPTION_MAX_LENGTH)
      .toBe(WORKSHOP_DESCRIPTION_MAX_LENGTH);
    expect(CARD_SOURCE_NAME_MAX_LENGTH).toBe(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);

    const boundaryNode = {
      kind: 'component' as const,
      id: 'daoyuan.core' as const,
      effectiveVersion: '5.2.0',
      displayName: 'n'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
      description: 'd'.repeat(WORKSHOP_DESCRIPTION_MAX_LENGTH),
      enabled: true,
      dependencies: [],
      conflicts: [],
      entries: [{
        entryId: 'daoyuan.worldbook.mvu_update',
        kind: 'worldbook' as const,
        sourceName: 's'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
        managementPath: null,
        defaultEnabled: true,
        currentEnabled: true,
        safePreview: null,
      }],
    };

    expect(workshopConfigurationPresentationNodeSchemaV1.safeParse(
      boundaryNode,
    ).success).toBe(true);
    expect(workshopConfigurationPresentationNodeSchemaV1.safeParse({
      ...boundaryNode,
      displayName: `${boundaryNode.displayName}x`,
    }).success).toBe(false);
    expect(workshopConfigurationPresentationNodeSchemaV1.safeParse({
      ...boundaryNode,
      description: `${boundaryNode.description}x`,
    }).success).toBe(false);
    expect(workshopConfigurationPresentationNodeSchemaV1.safeParse({
      ...boundaryNode,
      entries: [{
        ...boundaryNode.entries[0],
        sourceName: `${boundaryNode.entries[0]!.sourceName}x`,
      }],
    }).success).toBe(false);

    expect(workshopConfigurationPresentationNodeSchemaV1.safeParse({
      kind: 'package',
      id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      packageType: 'mod',
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      description: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
      enabled: true,
      dependencies: [],
      conflicts: [],
      entries: [{
        ...boundaryNode.entries[0],
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
        sourceName: '',
      }],
    }).success).toBe(true);
  });

  it('gives historically valid blank Worldbook comments a bounded display fallback', () => {
    expect(packageEntryPresentation({
      type: 'worldbook',
      content: { comment: '', content: 'Body' },
    } as never)).toEqual({
      sourceName: '未命名 Worldbook',
      safePreview: 'Body',
    });
  });

  it('returns only the exact presentation bound to the immutable manifest', () => {
    const { card, presentation } = fixtures();

    expect(bindBuiltinEntryPresentations(card, presentation).get(
      'daoyuan.worldbook.mvu_update',
    )).toMatchObject({
      managementPath: 'source.json#data.character_book.entries[id=227]',
      safePreview: 'protocol',
    });
  });

  it.each([
    ['manifest hash', (value: PublishedCardManifestPresentationSnapshot) => ({
      ...value,
      cardManifestHash: `sha256:${'f'.repeat(64)}` as const,
    })],
    ['source content hash', (value: PublishedCardManifestPresentationSnapshot) => ({
      ...value,
      presentation: {
        ...value.presentation,
        sourceContentHash: `sha256:${'f'.repeat(64)}` as const,
      },
    })],
    ['entry binding', (value: PublishedCardManifestPresentationSnapshot) => ({
      ...value,
      presentation: {
        ...value.presentation,
        entries: value.presentation.entries.map((entry) => ({
          ...entry,
          sourceBinding: {
            ...entry.sourceBinding,
            contentHash: `sha256:${'f'.repeat(64)}` as const,
          },
        })),
      },
    })],
    ['management path', (value: PublishedCardManifestPresentationSnapshot) => ({
      ...value,
      presentation: {
        ...value.presentation,
        entries: value.presentation.entries.map((entry) => ({
          ...entry,
          managementPath: 'source.json#data.character_book.entries[id=228]',
        })),
      },
    })],
  ] as const)('fails closed for stale %s', (_label, mutate) => {
    const { card, presentation } = fixtures();

    expect(() => bindBuiltinEntryPresentations(card, mutate(presentation)))
      .toThrow(/CardManifest presentation/u);
  });
});
