import {
  cardManifestDataSchemaV1,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_V1_CORE_VERSIONS } from './build/reviewed-source-plan';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  compactRegistryCardManifest,
  decodeRegistryIndexWire,
  expandRegistryCardManifest,
  registryCardManifestSchemaV4,
  registryCardManifestSchema,
} from '@daoyuan/domain/registry/snapshot';

describe('Registry CardManifest entry-content projection', () => {
  it.each(CARD_MANIFEST_V1_CORE_VERSIONS)(
    'restores every field and the immutable V1 hash for core %s',
    async (coreVersion) => {
      const manifest = await loadPublishedCardManifest(coreVersion);
      const wire = compactRegistryCardManifest(manifest);
      const parsed = registryCardManifestSchema.parse(wire);
      const restored = expandRegistryCardManifest(parsed);

      expect(restored).toStrictEqual(manifest);
      await expect(computeCardManifestHash({ schemaVersion: 1, data: restored }))
        .resolves.toBe(await computeCardManifestHash({ schemaVersion: 1, data: manifest }));
    },
  );

  it('keeps old entry-content 1 manifests readable by V4 and rejects scripts without their tag', async () => {
    const old = compactRegistryCardManifest(await loadPublishedCardManifest('5.3.0'));
    expect(registryCardManifestSchemaV4.parse(old)).toStrictEqual(old);
    const current = compactRegistryCardManifest(await loadPublishedCardManifest('5.4.0'));
    expect(registryCardManifestSchemaV4.safeParse(current).success).toBe(false);
    const { contentVersion: _version, ...untagged } = current;
    expect(registryCardManifestSchema.safeParse(untagged).success).toBe(false);
  });

  it('preserves component membership order and absent optional source fields', async () => {
    const manifest = structuredClone(await loadPublishedCardManifest('5.4.2'));
    const component = manifest.components.find((candidate) => candidate.memberEntryIds.length > 1)!;
    component.memberEntryIds.reverse();
    const sourceEntry = manifest.entries.find((entry) => entry.provenance === 'source-backed')!;
    if (sourceEntry.provenance === 'source-backed') {
      delete sourceEntry.sourceBinding.tavernObservableHash;
    }
    const regexEntry = manifest.entries.find((entry) => entry.kind === 'regex'
      && entry.provenance === 'source-backed'
      && !manifest.entries.some((candidate) => candidate.provenance === 'build-generated'
        && candidate.derivedFromEntryId === entry.entryId))!;
    if (regexEntry.kind === 'regex' && regexEntry.provenance === 'source-backed') {
      delete regexEntry.tavernRegex;
    }

    expect(cardManifestDataSchemaV1.safeParse(manifest).success).toBe(true);
    const restored = expandRegistryCardManifest(
      registryCardManifestSchema.parse(compactRegistryCardManifest(manifest)),
    );
    expect(restored).toStrictEqual(manifest);
  });

  it('accepts explicit defaults without changing the canonical wire', async () => {
    const manifest = await loadPublishedCardManifest('5.4.2');
    const compact = compactRegistryCardManifest(manifest);
    const wire = {
      ...compact,
      source: { ...compact.source, aliases: manifest.source.aliases },
      components: compact.components.map((component) => ({
        ...component,
        memberEntryIds: component.memberEntryIds ?? [],
        dependencies: component.dependencies ?? {},
        conflicts: component.conflicts ?? {},
      })),
      entries: compact.entries.map((entry) => ({
        ...entry,
        defaultEnabled: entry.defaultEnabled ?? true,
      })),
    };

    const parsed = registryCardManifestSchema.parse(wire);
    expect(requireCanonicalJson(parsed)).toBe(requireCanonicalJson(wire));
    expect(expandRegistryCardManifest(parsed)).toStrictEqual(manifest);
  });

  it('rejects incomplete, mistyped, and additional compact wire fields', async () => {
    const wire = compactRegistryCardManifest(await loadPublishedCardManifest('5.4.2'));
    const sourceEntry = wire.entries.find((entry) => 'sourceBinding' in entry)!;
    const invalidEntries = [
      { entryId: sourceEntry.entryId },
      { ...sourceEntry, defaultEnabled: 'false' },
      { ...sourceEntry, kind: 'worldbook' },
      { ...sourceEntry, sourceBinding: { sourceId: 0 } },
      { ...sourceEntry, derivedFromEntryId: 'daoyuan.regex.source' },
    ];

    for (const entry of invalidEntries) {
      expect(registryCardManifestSchema.safeParse({ ...wire, entries: [entry] }).success)
        .toBe(false);
    }
    expect(registryCardManifestSchema.safeParse({
      ...wire,
      components: [{ ...wire.components[0], required: true }],
    }).success).toBe(false);
  });

  it('embeds current CardManifest v1 facts and rejects names owned by two manifests', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = { schemaVersion: 1, cardManifests: [], packages: [] };
    expect(decodeRegistryIndexWire({
      ...index,
      cardManifests: [v51, v52],
    }).cardManifests[1].source.formalName).toBe(v52.source.formalName);

    expect(() => decodeRegistryIndexWire({
      ...index,
      cardManifests: [
        {
          ...v51,
          source: { ...v51.source, formalName: v52.source.formalName },
        },
        v52,
      ],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      cardManifests: [v52, v51],
    })).toThrow();
  });
});
