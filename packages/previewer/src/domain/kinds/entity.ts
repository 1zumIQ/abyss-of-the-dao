import type { WorkshopControlledBody } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  worldbookEntrySchemaV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  builtinWorldbookIdentity, projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';
import { compareInstalledContent } from '@daoyuan/previewer/domain/installed-content';

import type { PreviewerEntryKind, PreviewerEntrySource } from './behavior';
import { contentFields, pickFields } from './fields';

const worldbookFieldLabels = Object.freeze({
  keys: "Trigger keywords",
  secondary_keys: "Secondary keywords",
  content: "Content",
  constant: "Constant",
  selective: "Selective matching",
  insertion_order: "Insertion order",
  position: "Insertion position",
  use_regex: "Regex matching",
  extensions: "Advanced settings",
} satisfies Readonly<Record<keyof WorkshopControlledBody<'worldbook'>, string>>);

function controlledWorldbookContent(entry: WorldbookEntryV1) {
  return pickFields(entry, worldbookFieldLabels);
}

/** Native switches, labels and image metadata do not rewrite the Worldbook body. */
export function sameWorldbookRecord(before: WorkshopEntryPatchJson, after: WorkshopEntryPatchJson) {
  if (before === after) return true;
  const observable = (content: WorkshopEntryPatchJson) => projectWorkshopDymodWorldbookObservableV2(
    (content as Readonly<{ worldbook: unknown }>).worldbook,
  );
  return canonicalJsonEquals(observable(before), observable(after));
}

/** Worldbook and character entries are installed as card Worldbook entries. */
const worldbookSource: PreviewerEntrySource = {
  kind: 'worldbook',
  projections: (snapshot) => snapshot.projection.worldbooks,
  markerField: 'comment',
  managed(snapshot, sourceIndex) {
    const source = snapshot.tavern?.worldbookSources[sourceIndex];
    if (source?.managed === undefined || source.managed === null) return null;
    const marker = source.managed;
    return {
      marker,
      placed: source.source === 'managed-additional'
        && isWorkshopEntityEntryKind(marker.kind),
      recordedBy: () => true,
    };
  },
  locatesLedgerEntry: (snapshot, sourceIndex) => (
    snapshot.projection.worldbooks[sourceIndex] !== undefined
  ),
};

/**
 * Worldbook and character entries share the entity body: one Worldbook entry
 * in Tavern labeled by its comment, plus the entity metadata the Ledger records.
 */
export function entityPreviewerKind(
  kind: WorkshopEntityEntryKind,
): PreviewerEntryKind<WorkshopEntityEntryKind> {
  return {
    source: worldbookSource,
    body: (entry) => entry.content.worldbook,
    controlled: controlledWorldbookContent,
    compareContent: compareInstalledContent,
    tavern: {
      observable: projectWorkshopDymodWorldbookObservableV2,
      schema: worldbookEntrySchemaV1,
    },
    wholeFields: false,
    switchField: { key: 'enabled', inverted: false },
    fields: contentFields(kind, worldbookFieldLabels),
    signedMarker: (definition) => ({ kind: definition.type, content: definition.content }),
    core: {
      // As the Tavern host reads it: the captured record, while it still
      // hashes to the published behavior under its registered UID and name,
      // with that name and the author default as its identity.
      original(entry, capture) {
        if (
          capture === null
          || capture.identity.kind !== 'tavern-observable'
          || capture.identity.value.kind !== 'worldbook'
          || typeof capture.sourceId !== 'number'
          || capture.sourceId !== entry.sourceBinding.sourceId
          || capture.sourceName !== entry.sourceBinding.sourceName
        ) {
          return null;
        }
        try {
          return projectTavernOriginalToWorkshopEntryContent({
            kind,
            observable: capture.identity.value,
            identity: builtinWorldbookIdentity(capture.sourceId, capture.sourceName, entry.defaultEnabled),
          }) as WorkshopEntryPatchJson;
        } catch {
          return null;
        }
      },
      compare(capture, expected) {
        if (capture.kind !== 'tavern-observable' || capture.value.kind !== 'worldbook') return null;
        try {
          const projected = projectWorkshopDymodWorldbookObservableV2(
            (expected as Readonly<{ worldbook?: unknown }>).worldbook,
          );
          return projected.kind === 'worldbook'
            ? compareInstalledContent(capture.value.content, projected.content)
            : 'modified';
        } catch {
          return 'modified';
        }
      },
    },
    reusesLedgerMetadata: (entry, definition) => (
      // Snapshot v6 has no character switches to compare with signed values.
      !(definition.type === 'character' && definition.content.injection !== undefined)
      && entry.displayName === definition.content.displayName
      && canonicalJsonEquals(entry.images, definition.content.images)
    ),
  };
}
