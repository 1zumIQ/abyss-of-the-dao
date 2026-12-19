import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  CardManifestCatalogIntegrityError,
  CardManifestNameConflictError,
  createCardManifestExactNameIndex,
  validateCardManifestCatalogIntegrity,
  validateCardManifestCatalogTargetIntegrity,
} from '@daoyuan/rules/card-manifest-integrity';
import {
  cardManifestCodec,
  type CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';
import publishedV52Manifest from './published-manifests/5.2.0';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';

const bridgeNode = {
  id: 'dlc:daoyuan.bridge',
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
} as const;

const cyclicBridgeInventory = [
  { ...bridgeNode, dependencies: { 'dlc:daoyuan.loop': '^1.0.0' } },
  { id: 'dlc:daoyuan.loop', dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' }, conflicts: {} },
] as const;

function manifestWithComponentRelations(
  componentId: string,
  relations: Readonly<{
    dependencies?: Readonly<Record<string, string>>;
    conflicts?: Readonly<Record<string, string>>;
  }>,
) {
  const manifest = structuredClone(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data);
  manifest.components = manifest.components.map((component) => (
    component.id === componentId
      ? { ...component, ...relations }
      : component
  ));
  return manifest;
}

function manifestForCatalog(
  coreVersion: '5.1.0' | '5.2.0',
  catalogVersion: 'v51' | 'v52',
  formalName: string,
  aliases: string[] = [],
) {
  const manifest = structuredClone(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data);
  return {
    ...manifest,
    coreVersion,
    source: { ...manifest.source, catalogVersion, formalName, aliases },
    components: manifest.components.map((component) => (
      component.id === 'daoyuan.桃花灼灼'
        ? {
            ...component,
            dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
          }
        : component
    )),
  };
}

function reviewedV52Manifest(): CardManifestDataV1 {
  return structuredClone(cardManifestCodec.decode(publishedV52Manifest).data);
}

function requireComponent(
  manifest: CardManifestDataV1,
  componentId: string,
): CardManifestDataV1['components'][number] {
  const component = manifest.components.find(({ id }) => id === componentId);
  if (!component) throw new Error(`Missing test component ${componentId}`);
  return component;
}

describe('CardManifest frozen-catalog integrity', () => {
  it('accepts a complete built-in graph', () => {
    expect(validateCardManifestCatalogIntegrity(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    )).toEqual(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data);
    expect(validateCardManifestCatalogIntegrity(reviewedV52Manifest()))
      .toEqual(reviewedV52Manifest());
  });

  it.each([
    ['alternate source entry ID', (manifest: CardManifestDataV1) => {
      const relation = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
      const alternateSourceId = `${relation.sourceEntryId}.alternate`;
      const source = manifest.entries.find(
        ({ entryId }) => entryId === relation.sourceEntryId,
      );
      const generated = manifest.entries.find(
        ({ entryId }) => entryId === relation.generatedEntryId,
      );
      if (!source || !generated || generated.provenance !== 'build-generated') {
        throw new Error('Missing reviewed test relation');
      }
      source.entryId = alternateSourceId;
      generated.derivedFromEntryId = alternateSourceId;
      const legacy = requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
      );
      legacy.memberEntryIds = legacy.memberEntryIds.map((entryId) => (
        entryId === relation.sourceEntryId ? alternateSourceId : entryId
      ));
    }],
    ['ninth generated entry', (manifest: CardManifestDataV1) => {
      const relation = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
      const generated = manifest.entries.find(
        ({ entryId }) => entryId === relation.generatedEntryId,
      );
      if (!generated || generated.provenance !== 'build-generated') {
        throw new Error('Missing reviewed generated test entry');
      }
      const ninth = {
        ...structuredClone(generated),
        entryId: `${relation.generatedEntryId}.extra`,
      };
      manifest.entries.push(ninth);
      requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
      ).memberEntryIds.push(ninth.entryId);
    }],
    ['missing component member', (manifest: CardManifestDataV1) => {
      requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
      ).memberEntryIds.pop();
    }],
    ['wrong component owner', (manifest: CardManifestDataV1) => {
      const sourceEntryId =
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId;
      const legacy = requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
      );
      legacy.memberEntryIds = legacy.memberEntryIds.filter(
        (entryId) => entryId !== sourceEntryId,
      );
      requireComponent(manifest, 'daoyuan.regex.core')
        .memberEntryIds.push(sourceEntryId);
    }],
    ['crossed source/generated relation', (manifest: CardManifestDataV1) => {
      const [firstRelation, secondRelation] =
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;
      const firstGenerated = manifest.entries.find(
        ({ entryId }) => entryId === firstRelation.generatedEntryId,
      );
      const secondGenerated = manifest.entries.find(
        ({ entryId }) => entryId === secondRelation.generatedEntryId,
      );
      if (!firstGenerated || !secondGenerated) {
        throw new Error('Missing generated test entries');
      }
      firstGenerated.entryId = secondRelation.generatedEntryId;
      secondGenerated.entryId = firstRelation.generatedEntryId;
    }],
    ['wrong dependency range', (manifest: CardManifestDataV1) => {
      requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
      ).dependencies = { 'daoyuan.core': '>=5.0.0 <6.0.0' };
    }],
    ['non-mutual conflict', (manifest: CardManifestDataV1) => {
      requireComponent(
        manifest,
        WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
      ).conflicts = {};
    }],
    ['unsupported core version', (manifest: CardManifestDataV1) => {
      manifest.coreVersion = '5.4.0';
    }],
  ] as const)(
    'rejects a Workshop character Regex catalog with %s',
    (_label, mutate) => {
      const manifest = reviewedV52Manifest();
      mutate(manifest);

      expect(() => validateCardManifestCatalogIntegrity(manifest))
        .toThrow(CardManifestCatalogIntegrityError);
    },
  );

  it('lets a generated character Regex differ from its source only by replacement and its reviewed find expression', () => {
    const relation = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
    const decodeWithFindRegex = (findRegex: string) => {
      const manifest = reviewedV52Manifest();
      const generated = manifest.entries.find(
        ({ entryId }) => entryId === relation.generatedEntryId,
      );
      if (generated?.provenance !== 'build-generated') {
        throw new Error('Missing reviewed generated test entry');
      }
      generated.tavernRegex.findRegex = findRegex;
      return cardManifestCodec.safeDecode({ schemaVersion: 1, data: manifest });
    };
    const source = reviewedV52Manifest().entries.find(
      ({ entryId }) => entryId === relation.sourceEntryId,
    );
    if (
      source?.kind !== 'regex'
      || source.provenance !== 'source-backed'
      || !source.tavernRegex
    ) {
      throw new Error('Missing reviewed source test entry');
    }

    expect(decodeWithFindRegex(workshopCharacterPoolFindRegex(relation.slot)).success)
      .toBe(true);
    // Manifests published before the correction keep the source expression.
    expect(decodeWithFindRegex(source.tavernRegex.findRegex).success).toBe(true);
    expect(decodeWithFindRegex(`${workshopCharacterPoolFindRegex(relation.slot)}i`).success)
      .toBe(false);
    expect(decodeWithFindRegex(
      workshopCharacterPoolFindRegex(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[1].slot),
    ).success).toBe(false);
  });

  it('fails closed on package edges unless the frozen inventory supplies them', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });

    expect(() => validateCardManifestCatalogIntegrity(manifest)).toThrow(
      'Unknown dependency target dlc:daoyuan.bridge',
    );
    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [bridgeNode],
    )).not.toThrow();
  });

  it('validates cross-catalog targets without inventing a selected package graph', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });

    expect(validateCardManifestCatalogTargetIntegrity(
      manifest,
      cyclicBridgeInventory,
    ).manifest).toEqual(manifest);
    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      cyclicBridgeInventory,
    )).toThrow('Resolver dependency cycle');
  });

  it('reads a package dependency on a card component as a dependency on the core', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });
    // A historical package relation never names a component node, so it
    // cannot close a cycle through one.
    const componentDependentBridge = {
      ...bridgeNode,
      dependencies: { 'daoyuan.聚宝乾坤': '>=5.2.0 <6.0.0' },
    };

    expect(validateCardManifestCatalogIntegrity(manifest, [componentDependentBridge]))
      .toEqual(manifest);
  });

  it('requires every dependency and conflict target to exist', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      conflicts: { 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.missing': '*' },
    });

    expect(() => validateCardManifestCatalogIntegrity(manifest)).toThrow(
      'Unknown conflict target mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.missing',
    );
  });

  it('requires every non-core component to reach core through hard dependencies', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });
    const deadBridge = { ...bridgeNode, dependencies: {} };

    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [deadBridge],
    )).toThrow('CardComponent daoyuan.聚宝乾坤 does not reach daoyuan.core');
  });

  it('rejects cycles in the package inventory a manifest depends on', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });

    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      cyclicBridgeInventory,
    )).toThrow(CardManifestCatalogIntegrityError);
  });
});

describe('CardManifest exact name catalog', () => {
  it('looks up only exact case-sensitive formal names and aliases', () => {
    const index = createCardManifestExactNameIndex([
      manifestForCatalog('5.2.0', 'v52', 'Formal Name', ['Alias Name']),
    ]);

    expect(index.entries.map(({ name }) => name)).toEqual(['Alias Name', 'Formal Name']);
    expect(index.find('Formal Name')).toMatchObject({
      coreVersion: '5.2.0',
      kind: 'formal',
    });
    expect(index.find('Alias Name')).toMatchObject({
      coreVersion: '5.2.0',
      kind: 'alias',
    });
    expect(index.find('formal name')).toBeUndefined();
    expect(index.find(' Formal Name')).toBeUndefined();
  });

  it.each([
    ['formal/formal', 'Shared', [], 'Shared', []],
    ['formal/alias', 'First', ['Shared'], 'Shared', []],
    ['alias/alias', 'First', ['Shared'], 'Second', ['Shared']],
  ])('rejects cross-manifest %s conflicts', (
    _label,
    firstFormal,
    firstAliases,
    secondFormal,
    secondAliases,
  ) => {
    expect(() => createCardManifestExactNameIndex([
      manifestForCatalog('5.2.0', 'v52', firstFormal, firstAliases),
      manifestForCatalog('5.1.0', 'v51', secondFormal, secondAliases),
    ])).toThrow(CardManifestNameConflictError);
  });
});
