import { tavernCompatibilityRecord } from '@daoyuan/previewer/domain/tavern-local-snapshot';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  worldbookEntrySchemaV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { projectWorkshopDymodWorldbookObservableV2 } from '@daoyuan/rules/tavern-projection';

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
    const tavern = snapshot.format === 'workshop-tavern-snapshot';
    const entries = snapshot.projection.worldbooks;
    const projection = tavern ? entries[sourceIndex] : entries.find(candidate => candidate.sourceIndex === sourceIndex);
    const raw = tavern
      ? projection && tavernCompatibilityRecord(projection)
      : cardRecords().worldbooks[sourceIndex];
    if (!isLocalJsonObject(raw)) return null;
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
    reusesLedgerMetadata: (entry, definition) => (
      // Snapshot v6 has no character switches to compare with signed values.
      !(definition.type === 'character' && definition.content.injection !== undefined)
      && entry.displayName === definition.content.displayName
      && canonicalJsonEquals(entry.images, definition.content.images)
    ),
  };
}
