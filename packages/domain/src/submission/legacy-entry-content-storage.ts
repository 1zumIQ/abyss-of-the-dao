import {
  isWorkshopEntryResourceKind,
  entryContentSourceKey,
  type EntryContentResolver,
  type EntryContentResourceV1,
  type EntryContentSourceV1,
  type WorkshopEntryResourceMetadata,
} from '@daoyuan/domain/entry-content/resource';
import { readEntryContentResourcesInBatches } from './resource-entries';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

/**
 * Storage form of a frozen v1–v3 record after its Regex/script bodies moved
 * to resources. Frozen records keep their recorded version, hash and length:
 * only each moved entry's `content` value is replaced by a marker naming the
 * resource that holds that exact value. Full readers reconstruct the original
 * value before the historical hash check; narrow readers use the marker
 * metadata without fetching. Current writers never produce markers.
 */
export const LEGACY_ENTRY_CONTENT_MARKER_KEY = '$daoyuanEntryContentResource';

export type LegacyEntryContentMarkerSource = Readonly<Pick<EntryContentSourceV1, 'privateObjectId' | 'blobId' | 'byteLength'>>;

export type LegacyEntryContentMarker = WorkshopEntryResourceMetadata & Readonly<{
  [LEGACY_ENTRY_CONTENT_MARKER_KEY]: LegacyEntryContentMarkerSource;
}>;

export function legacyEntryContentMarker(
  source: LegacyEntryContentMarkerSource,
  metadata: WorkshopEntryResourceMetadata,
): LegacyEntryContentMarker {
  return {
    [LEGACY_ENTRY_CONTENT_MARKER_KEY]: {
      privateObjectId: source.privateObjectId,
      blobId: source.blobId,
      byteLength: source.byteLength,
    },
    name: metadata.name,
    enabled: metadata.enabled,
    localId: metadata.localId,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isLegacyEntryContentMarker(value: unknown): value is LegacyEntryContentMarker {
  return isRecord(value) && isRecord(value[LEGACY_ENTRY_CONTENT_MARKER_KEY]);
}

type MarkedEntry = Readonly<{ type: string; content: LegacyEntryContentMarker }>;

function isMarkedEntry(value: unknown): value is MarkedEntry {
  return isRecord(value)
    && typeof value.type === 'string'
    && isWorkshopEntryResourceKind(value.type)
    && isLegacyEntryContentMarker(value.content);
}

/** Every marker in a stored record, in traversal order. */
export function collectLegacyEntryContentMarkers(stored: unknown): readonly MarkedEntry[] {
  const found: MarkedEntry[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (isMarkedEntry(value)) {
      found.push(value);
    } else if (isRecord(value)) {
      Object.values(value).forEach(visit);
    }
  };
  visit(stored);
  return found;
}

export function hasLegacyEntryContentMarkers(stored: unknown): boolean {
  return collectLegacyEntryContentMarkers(stored).length > 0;
}

function mapJson(value: unknown, map: (entry: MarkedEntry) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => mapJson(item, map));
  if (isMarkedEntry(value)) return map(value);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapJson(item, map)]));
}

/**
 * The record's original value: each marker replaced by the exact content its
 * resource holds. The caller then runs the record's historical hash check and
 * decoder unchanged.
 */
export function reconstructLegacyEntryContentRecord(
  stored: unknown,
  resolver: EntryContentResolver,
): Promise<unknown> {
  return runPromise(reconstructRecord(stored, resolver));
}

const reconstructRecord = (
  stored: unknown,
  resolver: EntryContentResolver,
  resources = new Map<string, EntryContentResourceV1>(),
  markers = collectLegacyEntryContentMarkers(stored),
): Effect.Effect<unknown, unknown> => Effect.gen(function* () {
  const sources = new Map(markers.map(({ content }) => {
    const source = content[LEGACY_ENTRY_CONTENT_MARKER_KEY];
    return [entryContentSourceKey(source), source] as const;
  }));
  yield* readEntryContentResourcesInBatches([...sources.values()], (source) => source, resolver, (source, resource) => {
    resources.set(entryContentSourceKey(source), resource);
  });
  return yield* Effect.try({
    try: () => mapJson(stored, (entry) => {
      const resource = resources.get(entryContentSourceKey(entry.content[LEGACY_ENTRY_CONTENT_MARKER_KEY]))!;
      if ('patch' in resource || resource.type !== entry.type) {
        throw new TypeError(`Legacy ${entry.type} entry resource holds ${resource.type} content`);
      }
      return { ...entry, content: resource.content };
    }),
    catch: (error) => error,
  });
});

export type LegacyEntryContentRecordLocation =
  | 'submission_content'
  | 'validation_snapshot'
  | 'release_authoring_snapshot';

type Envelope = Readonly<{ schemaVersion: number; data: Record<string, unknown> }>;

function requireEnvelope(value: unknown): Envelope {
  if (!isRecord(value) || typeof value.schemaVersion !== 'number' || !isRecord(value.data)) {
    throw new TypeError('Legacy entry content record is not a versioned envelope');
  }
  return value as Envelope;
}

/**
 * The shipped v1/v2 additions, applied at the JSON level: v1 gains the empty
 * preset collection and v1/v2 the entry-content 1 tag that v3 records.
 */
function liftContentDataToV4(envelope: Envelope, source: (entry: MarkedEntry) => EntryContentSourceV1): Envelope {
  if (envelope.schemaVersion > 3) return envelope;
  let data = envelope.data;
  if (envelope.schemaVersion === 1) {
    data = {
      ...data,
      openingPresets: {},
      ordering: { ...(data.ordering as Record<string, unknown>), openingPresetOrder: [] },
    };
  }
  if (envelope.schemaVersion <= 2) data = { ...data, contentVersion: 1 };
  return {
    schemaVersion: 4,
    data: mapJson(data, (entry) => {
      const marker = entry.content;
      return {
        type: entry.type,
        name: marker.name,
        enabled: marker.enabled,
        ...(entry.type === 'regex' ? { localId: marker.localId } : {}),
        source: source(entry),
      };
    }) as Record<string, unknown>,
  };
}

function draftPrivateSource(entry: MarkedEntry): EntryContentSourceV1 {
  return { kind: 'draft_private', ...entry.content[LEGACY_ENTRY_CONTENT_MARKER_KEY] };
}

/**
 * Projects a marked frozen record to its current-version envelope without
 * fetching: markers become references bound to the same objects. Narrow and
 * reference readers decode the result with the current codec; it is a read
 * projection, never written back.
 */
export function normalizeLegacyEntryContentRecord(
  location: LegacyEntryContentRecordLocation,
  stored: unknown,
): Envelope {
  const outer = requireEnvelope(stored);
  if (location === 'submission_content') return liftContentDataToV4(outer, draftPrivateSource);
  if (location === 'validation_snapshot') {
    return {
      schemaVersion: Math.max(outer.schemaVersion, 4),
      data: { ...outer.data, draft: liftContentDataToV4(requireEnvelope(outer.data.draft), draftPrivateSource) },
    };
  }
  const releaseId = outer.data.releaseId;
  if (typeof releaseId !== 'string') throw new TypeError('Legacy release authoring snapshot has no release ID');
  return {
    schemaVersion: Math.max(outer.schemaVersion, 4),
    data: {
      ...outer.data,
      content: liftContentDataToV4(requireEnvelope(outer.data.content), (entry) => ({
        kind: 'inherited_release',
        releaseId,
        ...entry.content[LEGACY_ENTRY_CONTENT_MARKER_KEY],
      })),
    },
  };
}

/**
 * Reads a stored record for the current codec: a marked frozen record becomes
 * its current-version projection; any other value is returned unchanged.
 */
export function readLegacyEntryContentRecord(location: LegacyEntryContentRecordLocation, stored: unknown): unknown {
  return hasLegacyEntryContentMarkers(stored) ? normalizeLegacyEntryContentRecord(location, stored) : stored;
}

export type FrozenRecordIdentity = Readonly<{ sha256: string; payloadBytes: number }>;

/**
 * Narrow-read hash check of a frozen record whose row records only a hash.
 * Same rule as `frozenRecordIdentityMatches`: a marked record keeps the hash
 * of its original value, so its marker form is accepted here and checked in
 * full by `verifyLegacyEntryContentRecord` where bodies are read.
 */
export function frozenRecordHashMatches(stored: unknown, actualSha256: string, recordedSha256: string): boolean {
  return actualSha256 === recordedSha256 || hasLegacyEntryContentMarkers(stored);
}

/**
 * Narrow-read identity check of a frozen record. A marked record keeps the
 * recorded identity of its original value, which only reconstruction can
 * match: narrow readers accept its marker form (frozen rows are immutable and
 * decoding still validates the structure); full readers check it with
 * `verifyLegacyEntryContentRecord`.
 */
export function frozenRecordIdentityMatches(
  stored: unknown,
  actual: FrozenRecordIdentity,
  recorded: FrozenRecordIdentity,
): boolean {
  return (actual.sha256 === recorded.sha256 && actual.payloadBytes === recorded.payloadBytes)
    || hasLegacyEntryContentMarkers(stored);
}

/**
 * Full-read identity check of a marked record: its original value is
 * reconstructed and checked against the recorded identity. The caller uses
 * the returned resolver for this record's materialization, reusing the exact
 * resources just verified even when they exceed the store's batch cache.
 * An unmarked record needs no reconstruction or additional cache.
 */
export function verifyLegacyEntryContentRecord(
  stored: unknown,
  /** A release authoring snapshot records only its hash. */
  recorded: Pick<FrozenRecordIdentity, 'sha256'> & Partial<FrozenRecordIdentity>,
  resolver: EntryContentResolver,
  identify: (value: unknown) => FrozenRecordIdentity,
): Promise<EntryContentResolver | null> {
  return runPromise(Effect.gen(function* () {
    const markers = collectLegacyEntryContentMarkers(stored);
    if (markers.length === 0) return resolver;
    const resources = new Map<string, EntryContentResourceV1>();
    const actual = identify(yield* reconstructRecord(stored, resolver, resources, markers));
    if (
      actual.sha256 !== recorded.sha256
      || (recorded.payloadBytes !== undefined && actual.payloadBytes !== recorded.payloadBytes)
    ) return null;
    return {
      read(source) {
        const resource = resources.get(entryContentSourceKey(source));
        return resource ? Promise.resolve(resource) : resolver.read(source);
      },
    } satisfies EntryContentResolver;
  }));
}
