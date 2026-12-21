import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_SCHEMA_VERSION,
  cardManifestDataSchemaV2,
  type CardManifestEnvelopeV2,
} from '@daoyuan/domain/card-manifest';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';

import { BUNDLE_CORE_VERSION, builtinDlcsForManifest } from '@daoyuan/content/workshop-identity';
import { loadPublishedCardCoreSnapshot } from './published';
import { applyManifestDelta } from './published-manifests/_delta';
import { computeManifestDelta, readRegisteredCardSource } from './build/generate-published-manifests';
import {
  CARD_MANIFEST_V1_CORE_VERSIONS,
  cardManifestSchemaVersionOf,
  planReviewedCardSourceV2,
  reviewedCardEntryGroups,
} from './build/reviewed-source-plan';
import { buildCardManifestV2FromParsedSource } from './build/source-builder';

const v2Builds = new Map<CardManifestCoreVersion, CardManifestEnvelopeV2>();
function buildV2(coreVersion: CardManifestCoreVersion): CardManifestEnvelopeV2 {
  if (!v2Builds.has(coreVersion)) {
    const source = readRegisteredCardSource(coreVersion);
    v2Builds.set(
      coreVersion,
      buildCardManifestV2FromParsedSource(source, planReviewedCardSourceV2(source, coreVersion).plan),
    );
  }
  return v2Builds.get(coreVersion)!;
}

describe('CardManifest schema version per registration', () => {
  it('keeps every shipped core on its published v1 manifest', async () => {
    for (const coreVersion of CARD_MANIFEST_V1_CORE_VERSIONS) {
      expect(CARD_MANIFEST_CORE_VERSIONS).toContain(coreVersion);
      expect(cardManifestSchemaVersionOf(coreVersion)).toBe(CARD_MANIFEST_SCHEMA_VERSION);
      expect((await loadPublishedCardCoreSnapshot(coreVersion)).published.schemaVersion)
        .toBe(CARD_MANIFEST_SCHEMA_VERSION);
    }
  });

  it.each(['5.4.2', '5.6.0', ...CARD_MANIFEST_CORE_VERSIONS.slice(CARD_MANIFEST_CORE_VERSIONS.indexOf(BUNDLE_CORE_VERSION))])('binds the runtime projection of %s to the verified manifest and rejects overlapping ownership', async (coreVersion) => {
    const { card, cardManifestHash, published } = await loadPublishedCardCoreSnapshot(coreVersion);
    const bundles = builtinDlcsForManifest(card.coreVersion, cardManifestHash);
    if (published.schemaVersion === 2) expect(bundles).toHaveLength(11);
    const [first, second] = card.preinstalledDlcs!;
    expect(bundles.map(({ packageId, displayName, memberEntryIds }) => ({ packageId, displayName, memberEntryIds })))
      .toEqual(card.preinstalledDlcs);
    for (const { memberEntryIds, uids, regexIds } of bundles) {
      const ids = memberEntryIds.map(id => card.entries.find(entry => entry.entryId === id)?.sourceBinding.sourceId);
      expect(ids.filter(id => typeof id === 'number')).toEqual(uids);
      expect(ids.filter(id => typeof id === 'string')).toEqual(regexIds);
    }
    expect(() => builtinDlcsForManifest(card.coreVersion, 'sha256:' + '0'.repeat(64))).toThrow();
    const overlap = { ...second, memberEntryIds: first!.memberEntryIds };
    expect(cardManifestDataSchemaV2.safeParse({ ...card, preinstalledDlcs: [first, overlap] }).success).toBe(false);
  });

  it('publishes every later registration as a single-core v2 manifest', () => {
    for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
      expect(cardManifestSchemaVersionOf(coreVersion)).toBe(
        (CARD_MANIFEST_V1_CORE_VERSIONS as readonly string[]).includes(coreVersion) ? 1 : 2,
      );
    }
    expect(cardManifestSchemaVersionOf('9.9.9' as CardManifestCoreVersion)).toBe(2);
  });
});

describe.each(CARD_MANIFEST_V1_CORE_VERSIONS)('the single-core build of shipped core %s', (coreVersion) => {
  it('equals the single core its published v1 manifest normalizes to', async () => {
    const { card } = await loadPublishedCardCoreSnapshot(coreVersion);
    const built = buildV2(coreVersion);

    expect(built.schemaVersion).toBe(2);
    expect(Object.keys(built.data)).not.toContain('components');
    expect(built.data).toEqual(card);
  });
});

describe('single-core manifest deltas', () => {
  it('reproduce each v2 manifest from its predecessor, Entry Groups included', () => {
    const versions = CARD_MANIFEST_CORE_VERSIONS.slice(-4);
    for (let index = 1; index < versions.length; index += 1) {
      const base = buildV2(versions[index - 1]!);
      const target = buildV2(versions[index]!);
      const delta = computeManifestDelta(base, target);

      expect(Object.keys(delta)).not.toContain('components');
      expect(applyManifestDelta(structuredClone(base), delta)).toEqual(target);
    }
  });

  it('carries a changed Entry Group order and membership', () => {
    const base = buildV2('5.6.0');
    const [first, second, ...rest] = base.data.entryGroups;
    const target: CardManifestEnvelopeV2 = {
      ...base,
      data: {
        ...base.data,
        entryGroups: [
          second!,
          { ...first!, memberEntryIds: first!.memberEntryIds.slice(1) },
          ...rest,
        ],
      },
    };
    const delta = computeManifestDelta(base, target);

    expect(delta).toHaveProperty('entryGroupOrder');
    expect(applyManifestDelta(structuredClone(base), delta)).toEqual(target);
  });
});

describe('reviewed Entry Groups', () => {
  it('list an entry in every group that names it, in source order, without the core or empty groups', () => {
    const groups = reviewedCardEntryGroups(
      ['daoyuan.core', 'daoyuan.realm.xuantian', 'daoyuan.encounter.xuantian', 'daoyuan.wiki'],
      [
        { entryId: 'daoyuan.worldbook.a', entryGroupIds: ['daoyuan.realm.xuantian'] },
        { entryId: 'daoyuan.worldbook.b', entryGroupIds: ['daoyuan.encounter.xuantian', 'daoyuan.realm.xuantian'] },
        { entryId: 'daoyuan.worldbook.c', entryGroupIds: ['daoyuan.encounter.xuantian'] },
      ],
    );

    expect(groups.map(({ id, memberEntryIds }) => [id, memberEntryIds])).toEqual([
      ['daoyuan.realm.xuantian', ['daoyuan.worldbook.a', 'daoyuan.worldbook.b']],
      ['daoyuan.encounter.xuantian', ['daoyuan.worldbook.b', 'daoyuan.worldbook.c']],
    ]);
    expect(groups[0]).toMatchObject({ displayName: '玄天界', description: '玄天界内容开关及其完整引用目标。' });
  });
});
