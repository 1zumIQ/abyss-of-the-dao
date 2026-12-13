import 'server-only';

import {
  isPublishedCardCoreVersion,
  loadPublishedCardManifestSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

import {
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationViewSchemaV1,
  type CardManifestAdministrationViewV1,
} from '@daoyuan/workshop-administration/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

function projectManifestSummary(snapshot: PublishedCardManifestSnapshot) {
  return {
    ...(snapshot.manifest.contentVersion === undefined ? {} : { contentVersion: snapshot.manifest.contentVersion }),
    coreVersion: snapshot.manifest.coreVersion,
    cardManifestHash: snapshot.cardManifestHash,
    source: {
      catalogVersion: snapshot.manifest.source.catalogVersion,
      formalName: snapshot.manifest.source.formalName,
      aliases: [...snapshot.manifest.source.aliases],
      contentHash: snapshot.manifest.source.contentHash,
    },
    componentCount: snapshot.manifest.components.length,
    entryCount: snapshot.manifest.entries.length,
  };
}

export function projectCardManifestAdministrationView(
  selected: PublishedCardManifestSnapshot,
  snapshotsInPublishedOrder: readonly PublishedCardManifestSnapshot[],
): CardManifestAdministrationViewV1 {
  const entriesById = new Map(
    selected.manifest.entries.map((entry) => [entry.entryId, entry]),
  );
  return cardManifestAdministrationViewSchemaV1.parse({
    schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
    items: snapshotsInPublishedOrder.map(projectManifestSummary),
    selected: {
      ...projectManifestSummary(selected),
      validation: 'loader-and-codec-valid',
      components: selected.manifest.components.map((component) => ({
        id: component.id,
        displayName: component.displayName,
        description: component.description,
        required: component.required,
        dependencies: Object.entries(component.dependencies)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([targetId, range]) => ({ targetId, range })),
        conflicts: Object.entries(component.conflicts)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([targetId, range]) => ({ targetId, range })),
        entries: component.memberEntryIds.map((entryId) => {
          const entry = entriesById.get(entryId);
          if (!entry) {
            throw new TypeError(`CardComponent references unknown entry: ${entryId}`);
          }
          const identity = {
            entryId: entry.entryId,
            kind: entry.kind,
            defaultEnabled: entry.defaultEnabled,
          };
          if (entry.provenance === 'build-generated') {
            return {
              ...identity,
              provenance: entry.provenance,
              derivedFromEntryId: entry.derivedFromEntryId,
              targetIdentity: {
                id: entry.tavernRegex.id,
                scriptName: entry.tavernRegex.scriptName,
              },
            };
          }
          return {
            ...identity,
            provenance: entry.provenance,
            sourceBinding: {
              sourceType: entry.sourceBinding.sourceType,
              sourceId: entry.sourceBinding.sourceId,
              sourceName: entry.sourceBinding.sourceName,
              contentHash: entry.sourceBinding.contentHash,
            },
          };
        }),
      })),
    },
  });
}

export function readCardManifestAdministrationView(
  requestedCoreVersion?: string,
): Promise<CardManifestAdministrationViewV1 | null> {
  return runPromise(Effect.gen(function* () {
    const selectedVersion = requestedCoreVersion
      ?? CARD_MANIFEST_CORE_VERSIONS.at(-1);
    if (!selectedVersion || !isPublishedCardCoreVersion(selectedVersion)) {
      return null;
    }
    const snapshotsInPublishedOrder = yield* Effect.forEach(
      CARD_MANIFEST_CORE_VERSIONS,
      (coreVersion) => portStep(() => loadPublishedCardManifestSnapshot(coreVersion)),
      { concurrency: 'unbounded' },
    );
    const snapshotsByVersion = new Map(
      snapshotsInPublishedOrder.map((snapshot) => [
        snapshot.manifest.coreVersion,
        snapshot,
      ]),
    );
    const selected = snapshotsByVersion.get(selectedVersion);
    if (!selected) {
      throw new TypeError(`Published CardManifest is unavailable: ${selectedVersion}`);
    }
    return projectCardManifestAdministrationView(
      selected,
      snapshotsInPublishedOrder,
    );
  }));
}
