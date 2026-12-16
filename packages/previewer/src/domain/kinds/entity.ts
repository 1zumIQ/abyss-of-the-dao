import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  worldbookEntrySchemaV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';

import { isLocalJsonObject, isRecord } from '@daoyuan/previewer/domain/bounded-json';

import type { PreviewerEntryKind, PreviewerEntrySource } from './behavior';
import {
  contentFields,
  pickFields,
  projectControlledFields,
} from './fields';

const worldbookControlledKeys = [
  'keys',
  'secondary_keys',
  'content',
  'constant',
  'selective',
  'insertion_order',
  'position',
  'use_regex',
  'extensions',
] as const satisfies readonly (keyof WorldbookEntryV1)[];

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
} satisfies Readonly<Record<typeof worldbookControlledKeys[number], string>>);

function controlledWorldbookContent(entry: WorldbookEntryV1) {
  return pickFields(entry, worldbookControlledKeys);
}

/** Worldbook and character entries are installed as card Worldbook entries. */
const worldbookSource: PreviewerEntrySource = {
  kind: 'worldbook',
  projections: (snapshot) => snapshot.projection.worldbooks,
  marker: { records: 'worldbooks', field: 'comment' },
  locate(snapshot, sourceIndex, cardRecords) {
    const raw = cardRecords().worldbooks[sourceIndex];
    if (!isLocalJsonObject(raw)) return null;
    const projection = snapshot.projection.worldbooks.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    return {
      raw,
      enabled: projection?.enabled ?? null,
      contentIdentity: projection?.contentIdentity ?? null,
    };
  },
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
  fieldPrefix: string,
): PreviewerEntryKind<WorkshopEntityEntryKind> {
  return {
    source: worldbookSource,
    body: (entry) => entry.content.worldbook,
    controlled: controlledWorldbookContent,
    tavern: {
      observable: projectWorkshopDymodWorldbookObservableV2,
      parse: (candidate) => worldbookEntrySchemaV1.parse(candidate),
    },
    normalize(raw, body, original) {
      const projected = projectControlledFields(raw, original);
      if (!isRecord(projected)) return null;
      const parsed = worldbookEntrySchemaV1.safeParse({ ...body, ...projected });
      return parsed.success ? controlledWorldbookContent(parsed.data) : null;
    },
    wholeFields: false,
    switchField: { key: 'enabled', inverted: false },
    fields: contentFields(fieldPrefix, worldbookControlledKeys, worldbookFieldLabels),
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
            identity: {
              id: capture.sourceId,
              comment: capture.sourceName,
              enabled: entry.defaultEnabled,
              displayName: capture.sourceName,
            },
          }) as WorkshopEntryPatchJson;
        } catch {
          return null;
        }
      },
      matches(capture, expected) {
        if (capture.kind !== 'tavern-observable' || capture.value.kind !== 'worldbook') return null;
        try {
          const projected = projectWorkshopDymodWorldbookObservableV2(
            (expected as Readonly<{ worldbook?: unknown }>).worldbook,
          );
          return projected.kind === 'worldbook' && canonicalJsonEquals(projected.content, capture.value.content);
        } catch {
          return false;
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
