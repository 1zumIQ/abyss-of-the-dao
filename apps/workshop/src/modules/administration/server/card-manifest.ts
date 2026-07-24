import 'server-only';

import {
  isPublishedCardCoreVersion,
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationViewSchemaV1,
  type CardManifestAdministrationViewV1,
} from '@/modules/administration/domain';

function projectManifestSummary(snapshot: PublishedCardManifestSnapshot) {
  return {
    coreVersion: snapshot.manifest.coreVersion,
    cardManifestHash: snapshot.cardManifestHash,
    source: snapshot.manifest.source,
    componentCount: snapshot.manifest.components.length,
    entryCount: snapshot.manifest.entries.length,
  };
}

export async function readCardManifestAdministrationView(
  requestedCoreVersion?: string,
): Promise<CardManifestAdministrationViewV1 | null> {
  const selectedVersion = requestedCoreVersion
    ?? publishedCardCoreVersions.at(-1);
  if (!selectedVersion || !isPublishedCardCoreVersion(selectedVersion)) {
    return null;
  }
  const [selected, ...otherSnapshots] = await Promise.all([
    loadPublishedCardManifestSnapshot(selectedVersion),
    ...publishedCardCoreVersions
      .filter((version) => version !== selectedVersion)
      .map((version) => loadPublishedCardManifestSnapshot(version)),
  ]);
  const snapshotsByVersion = new Map(
    [selected, ...otherSnapshots].map((snapshot) => [
      snapshot.manifest.coreVersion,
      snapshot,
    ]),
  );
  const entriesById = new Map(
    selected.manifest.entries.map((entry) => [entry.entryId, entry]),
  );
  return cardManifestAdministrationViewSchemaV1.parse({
    schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
    items: publishedCardCoreVersions.map((version) => (
      projectManifestSummary(snapshotsByVersion.get(version)!)
    )),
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
        entries: component.memberEntryIds.map(
          (entryId) => entriesById.get(entryId)!,
        ),
      })),
    },
  });
}
