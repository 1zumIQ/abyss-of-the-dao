import 'server-only';

import {
  isPublishedCardCoreVersion,
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';

import {
  CARD_MANIFEST_ADMINISTRATION_ENTRY_KINDS,
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationViewSchemaV2,
  type CardManifestAdministrationView,
} from '@daoyuan/workshop-administration/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type CardBuiltinEntry = PublishedCardCoreSnapshot['card']['entries'][number];

function projectCoreSummary({ cardManifestHash, published, card }: PublishedCardCoreSnapshot) {
  return {
    ...(card.contentVersion === undefined ? {} : { contentVersion: card.contentVersion }),
    coreVersion: card.coreVersion,
    cardManifestHash,
    publishedSchemaVersion: published.schemaVersion,
    source: {
      catalogVersion: card.source.catalogVersion,
      formalName: card.source.formalName,
      aliases: [...card.source.aliases],
      contentHash: card.source.contentHash,
    },
    entryCount: card.entries.length,
    entryGroupCount: card.entryGroups.length,
  };
}

/** A group's members counted by kind, in kind order, for the kinds it has. */
function countMembersByKind(members: readonly Pick<CardBuiltinEntry, 'kind'>[]) {
  return CARD_MANIFEST_ADMINISTRATION_ENTRY_KINDS.flatMap((kind) => {
    const count = members.filter((member) => member.kind === kind).length;
    return count === 0 ? [] : [{ kind, count }];
  });
}

export function projectCardManifestAdministrationView(
  selected: PublishedCardCoreSnapshot,
  snapshotsInPublishedOrder: readonly PublishedCardCoreSnapshot[],
): CardManifestAdministrationView {
  const entriesById = new Map(
    selected.card.entries.map((entry) => [entry.entryId, entry]),
  );
  return cardManifestAdministrationViewSchemaV2.parse({
    schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
    items: snapshotsInPublishedOrder.map(projectCoreSummary),
    selected: {
      ...projectCoreSummary(selected),
      validation: 'loader-and-codec-valid',
      coreId: DAOYUAN_CORE_ID,
      entries: selected.card.entries.map((entry) => ({
        entryId: entry.entryId,
        kind: entry.kind,
        defaultEnabled: entry.defaultEnabled,
        sourceBinding: {
          sourceType: entry.sourceBinding.sourceType,
          sourceId: entry.sourceBinding.sourceId,
          sourceName: entry.sourceBinding.sourceName,
          contentHash: entry.sourceBinding.contentHash,
        },
      })),
      entryGroups: selected.card.entryGroups.map((group) => {
        const members = group.memberEntryIds.map((entryId) => {
          const entry = entriesById.get(entryId);
          if (!entry) {
            throw new TypeError(`Entry Group ${group.id} references an entry outside the core: ${entryId}`);
          }
          return {
            entryId: entry.entryId,
            kind: entry.kind,
            defaultEnabled: entry.defaultEnabled,
          };
        });
        return {
          id: group.id,
          displayName: group.displayName,
          description: group.description,
          memberCounts: countMembersByKind(members),
          members,
        };
      }),
    },
  });
}

export function readCardManifestAdministrationView(
  requestedCoreVersion?: string,
): Promise<CardManifestAdministrationView | null> {
  return runPromise(Effect.gen(function* () {
    const selectedVersion = requestedCoreVersion
      ?? CARD_MANIFEST_CORE_VERSIONS.at(-1);
    if (!selectedVersion || !isPublishedCardCoreVersion(selectedVersion)) {
      return null;
    }
    const snapshotsInPublishedOrder = yield* Effect.forEach(
      CARD_MANIFEST_CORE_VERSIONS,
      (coreVersion) => portStep(() => loadPublishedCardCoreSnapshot(coreVersion)),
      { concurrency: 'unbounded' },
    );
    const selected = snapshotsInPublishedOrder.find(
      (snapshot) => snapshot.card.coreVersion === selectedVersion,
    );
    if (!selected) {
      throw new TypeError(`Published CardManifest is unavailable: ${selectedVersion}`);
    }
    return projectCardManifestAdministrationView(
      selected,
      snapshotsInPublishedOrder,
    );
  }));
}
