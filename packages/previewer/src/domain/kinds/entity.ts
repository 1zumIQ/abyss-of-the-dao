import type { WorkshopControlledBody } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  worldbookEntrySchemaV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { retainedWorldbookMvuScope } from '@daoyuan/domain/tavern/installation';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  builtinWorldbookIdentity, projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';
import { compareInstalledContent } from '@daoyuan/previewer/domain/installed-content';

import type { PreviewerEntryKind, PreviewerEntrySource } from './behavior';
import { contentFields, pickFields } from './fields';

const worldbookFields = Object.freeze({
  keys: true,
  secondary_keys: true,
  content: true,
  constant: true,
  selective: true,
  insertion_order: true,
  position: true,
  use_regex: true,
  extensions: true,
} satisfies Readonly<Record<keyof WorkshopControlledBody<'worldbook'>, true>>);

function controlledWorldbookContent(entry: WorldbookEntryV1) {
  return pickFields(entry, worldbookFields);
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
    fields: contentFields(kind, worldbookFields),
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
        ) {
          return null;
        }
        try {
          return projectTavernOriginalToWorkshopEntryContent({
            kind,
            observable: capture.identity.value,
            identity: builtinWorldbookIdentity(capture.sourceId, entry.sourceBinding.sourceName, entry.defaultEnabled),
          }) as WorkshopEntryPatchJson;
        } catch {
          // A record no Entry Content projects to has no original.
          return null;
        }
      },
      comparable(capture, expected) {
        if (capture.kind !== 'tavern-observable' || capture.value.kind !== 'worldbook') return null;
        const projected = projectWorkshopDymodWorldbookObservableV2(
          (expected as Readonly<{ worldbook?: unknown }>).worldbook,
        );
        return { observed: capture.value.content, expected: projected.content };
      },
    },
    reusesLedgerMetadata: (entry, definition, installed, sourceName) => (
      // Captured inventories omit character switches. The physical title supplies the retained scope.
      !(definition.type === 'character' && definition.content.injection !== undefined)
      && entry.displayName === definition.content.displayName
      && retainedWorldbookMvuScope(installed, installed.displayName, entry.displayName, sourceName)
        === definition.content.mvuScope
      && canonicalJsonEquals(entry.images, definition.content.images)
    ),
  };
}
