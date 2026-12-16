import 'server-only';

import { createHash } from 'node:crypto';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

import {
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import type {
  CardBuiltinEntry,
  CardCoreVersion,
  CardSourceType,
  SourceContentHash,
} from '@daoyuan/domain/card-manifest';
import {
  cardOriginalsDocumentPathname,
  encodeCardOriginalsDocument,
  type CardOriginalV1,
} from '@daoyuan/domain/card-manifest/originals';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopPatchedEntryContentSchemaAt,
} from '@daoyuan/domain/entry-content';
import { replacementScriptContentSchema } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexObservableV1,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import {
  canonicalCardSourceRecord,
  canonicalCardSourceTavernObservable,
  cardSourceJsonSchema,
  observeCardSourceScripts,
  type CardSourceJson,
  type SourceRegexEntry,
  type SourceWorldbookEntry,
} from '../card-source/records';

/**
 * Why a built-in entry's original cannot be supplied. An unavailable original
 * blocks every change that needs it; it is never guessed.
 */
export type RegisteredCardSourceOriginalUnavailableReason =
  /** The registered card source could not be read or is not a card source. */
  | 'source-unavailable'
  /** The source has no record under the bound ID and name. */
  | 'source-entry-missing'
  /** The bound record is not the exact record the manifest binds. */
  | 'source-binding-mismatch'
  /** The manifest states no Tavern observable hash, or the record or its restored content observes another. */
  | 'observable-mismatch'
  /** No published Entry Content projects to the record. */
  | 'unrepresentable'
  /** The manifest's own `tavernRegex` is not the Regex the source binds. */
  | 'manifest-regex-mismatch';

/** One built-in entry's exact original as published Entry Content, or why it is unavailable. */
export type RegisteredCardSourceOriginal =
  | Readonly<{
      status: 'available';
      entryId: string;
      kind: CardBuiltinEntry['kind'];
      content: WorkshopEntryPatchJson;
    }>
  | Readonly<{
      status: 'unavailable';
      entryId: string;
      kind: CardBuiltinEntry['kind'];
      reason: RegisteredCardSourceOriginalUnavailableReason;
    }>;

/** The originals of every built-in entry of one exact registered card. */
export type RegisteredCardSourceOriginals = Readonly<{
  coreVersion: CardCoreVersion;
  /** The published CardManifest whose source bindings verified the originals. */
  cardManifestHash: SourceContentHash;
  /** Every built-in entry of the card, keyed by stable entry ID, in manifest order. */
  originals: Readonly<Record<string, RegisteredCardSourceOriginal>>;
  /** The original of one built-in entry; undefined when the card has no such entry. */
  original(entryId: string): RegisteredCardSourceOriginal | undefined;
}>;

/** The single-core snapshot of the exact published card the originals belong to. */
export type RegisteredCardCore = Pick<PublishedCardCoreSnapshot, 'cardManifestHash' | 'card'>;

type SourceRecords = Readonly<{
  worldbooks: ReadonlyMap<number, SourceWorldbookEntry>;
  regexes: ReadonlyMap<string, SourceRegexEntry>;
  scripts: ReadonlyMap<string, WorkshopTavernObservedScriptV1>;
}>;

type Derivation =
  | Readonly<{ content: WorkshopEntryPatchJson }>
  | Readonly<{ unavailable: RegisteredCardSourceOriginalUnavailableReason }>;

function sha256(canonical: string): string {
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
}

/** The hash of a canonical form, or null when the value has none. */
function hashOf(canonical: () => string): string | null {
  try {
    return sha256(canonical());
  } catch {
    return null;
  }
}

/** The restored content, or null when no Entry Content projects to the record. */
function restored<T>(restore: () => T): T | null {
  try {
    return restore();
  } catch {
    return null;
  }
}

function sameRecord(
  record: Readonly<Record<string, unknown>>,
  binding: Readonly<{ contentHash: string }>,
): boolean {
  return hashOf(() => canonicalCardSourceRecord(record)) === binding.contentHash;
}

/**
 * Whether the record and the content restored from it both observe the
 * behavior the manifest's `tavernObservableHash` names.
 */
function sameObservable(
  sourceType: 'worldbook' | 'regex',
  binding: Readonly<{ tavernObservableHash?: string | undefined }>,
  ...records: readonly Readonly<Record<string, unknown>>[]
): boolean {
  const expected = binding.tavernObservableHash;
  return expected !== undefined
    && records.every((record) => hashOf(() => canonicalCardSourceTavernObservable(sourceType, record)) === expected);
}

type BuiltinEntryOfSource<T extends CardSourceType> = Extract<
  CardBuiltinEntry,
  Readonly<{ sourceBinding: Readonly<{ sourceType: T }> }>
>;

/**
 * How each source type's records become published Entry Content: through the
 * observable projection the manifest builder hashes, then the Rules inverse
 * of the Tavern projection, which Preview and the Tavern host use for the
 * same entries. Only the identity Tavern states outside behavior comes from
 * the manifest: the bound ID, name and default switch.
 */
const ORIGINAL_OF_SOURCE: { readonly [T in CardSourceType]: (
  entry: BuiltinEntryOfSource<T>,
  records: SourceRecords,
) => Derivation } = {
  worldbook(entry, records) {
    const { sourceBinding: binding } = entry;
    const record = records.worldbooks.get(binding.sourceId);
    if (record?.comment !== binding.sourceName) return { unavailable: 'source-entry-missing' };
    if (!sameRecord(record, binding)) return { unavailable: 'source-binding-mismatch' };
    if (!sameObservable('worldbook', binding, record)) return { unavailable: 'observable-mismatch' };
    const content = restored(() => {
      const observable = projectWorkshopDymodWorldbookObservableV2(record);
      if (observable.kind !== 'worldbook') return null;
      return projectTavernOriginalToWorkshopEntryContent({
        kind: entry.kind,
        observable,
        identity: {
          id: binding.sourceId,
          comment: binding.sourceName,
          enabled: entry.defaultEnabled,
          displayName: binding.sourceName,
        },
      });
    });
    if (content === null) return { unavailable: 'unrepresentable' };
    if (!sameObservable('worldbook', binding, content.worldbook)) return { unavailable: 'observable-mismatch' };
    return { content: content as unknown as WorkshopEntryPatchJson };
  },
  regex(entry, records) {
    const { sourceBinding: binding } = entry;
    const record = records.regexes.get(binding.sourceId);
    if (record?.scriptName !== binding.sourceName) return { unavailable: 'source-entry-missing' };
    if (!sameRecord(record, binding)) return { unavailable: 'source-binding-mismatch' };
    if (!sameObservable('regex', binding, record)) return { unavailable: 'observable-mismatch' };
    const content = restored(() => {
      const observable = projectWorkshopDymodRegexObservableV1(record);
      if (observable.kind !== 'regex') return null;
      return projectTavernOriginalToWorkshopEntryContent({
        kind: 'regex',
        tavernRegex: {
          id: binding.sourceId,
          scriptName: binding.sourceName,
          enabled: entry.defaultEnabled,
          ...observable.content,
        },
      });
    });
    if (content === null) return { unavailable: 'unrepresentable' };
    if (!sameObservable('regex', binding, content)) return { unavailable: 'observable-mismatch' };
    if (entry.tavernRegex !== undefined) {
      const stated = restored(() => projectTavernOriginalToWorkshopEntryContent({
        kind: 'regex',
        tavernRegex: entry.tavernRegex!,
      }));
      if (stated === null || !canonicalJsonEquals(stated, content)) {
        return { unavailable: 'manifest-regex-mismatch' };
      }
    }
    return { content: content as unknown as WorkshopEntryPatchJson };
  },
  // A script has no observable hash: its binding names the record Tavern
  // Helper loads, and its body is that record without the host ID. The body
  // is the original only when projecting it back yields the record again.
  // PORT: Rules exports no inverse script projection; deduplicate there.
  script(entry, records) {
    const { sourceBinding: binding } = entry;
    const record = records.scripts.get(binding.sourceId);
    if (record?.name !== binding.sourceName) return { unavailable: 'source-entry-missing' };
    if (!sameRecord(record, binding)) return { unavailable: 'source-binding-mismatch' };
    const { id, ...body } = record;
    const content = replacementScriptContentSchema.safeParse(body);
    if (
      !content.success
      || !canonicalJsonEquals(
        restored(() => projectScriptEntryToObservedTavernHelperScriptV1(content.data, id, content.data.enabled)),
        record,
      )
    ) {
      return { unavailable: 'unrepresentable' };
    }
    return { content: content.data as unknown as WorkshopEntryPatchJson };
  },
};

function originalOf(entry: CardBuiltinEntry, records: SourceRecords | null): RegisteredCardSourceOriginal {
  const derivation: Derivation = records === null
    ? { unavailable: 'source-unavailable' }
    : (ORIGINAL_OF_SOURCE[entry.sourceBinding.sourceType] as (
        entry: CardBuiltinEntry,
        records: SourceRecords,
      ) => Derivation)(entry, records);
  const identity = { entryId: entry.entryId, kind: entry.kind };
  if ('unavailable' in derivation) {
    return Object.freeze({ ...identity, status: 'unavailable', reason: derivation.unavailable });
  }
  // A patch evaluates against the original under the published schema of
  // its kind; an original that schema rejects could never be patched.
  if (!workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entry.kind, 'published')
    .safeParse(derivation.content).success) {
    return Object.freeze({ ...identity, status: 'unavailable', reason: 'unrepresentable' });
  }
  return Object.freeze({ ...identity, status: 'available', content: derivation.content });
}

function indexSourceRecords(source: CardSourceJson): SourceRecords | null {
  const scripts = observeCardSourceScripts(source);
  if (scripts === null) return null;
  return {
    worldbooks: new Map(source.data.character_book.entries.map((record) => [record.id, record] as const)),
    regexes: new Map(source.data.extensions.regex_scripts.map((record) => [record.id, record] as const)),
    scripts: new Map(scripts.map((record) => [record.id, record] as const)),
  };
}

/**
 * The exact original of every built-in entry of one registered card, as
 * published Entry Content keyed by stable entry ID, derived from its
 * registered card source (`source.json` in `@daoyuan/data`). Each original is
 * verified against its manifest entry before it is returned: the bound record
 * must hash to the binding's `contentHash`, and a Worldbook or Regex record
 * and its restored content must both observe the binding's
 * `tavernObservableHash`. A built-in Regex whose manifest states its
 * `tavernRegex` must restore to the same content. An entry that fails any
 * check is unavailable with the reason.
 */
export function deriveRegisteredCardSourceOriginals(
  core: RegisteredCardCore,
  rawSource: unknown,
): RegisteredCardSourceOriginals {
  const source = cardSourceJsonSchema.safeParse(rawSource);
  const records = source.success ? indexSourceRecords(source.data) : null;
  const originals = Object.freeze(Object.fromEntries(
    core.card.entries.map((entry) => [entry.entryId, originalOf(entry, records)] as const),
  ));
  return Object.freeze({
    coreVersion: core.card.coreVersion,
    cardManifestHash: core.cardManifestHash,
    originals,
    original: (entryId: string) => (Object.hasOwn(originals, entryId) ? originals[entryId] : undefined),
  });
}

/** Port: the raw registered card source (`source.json`) of one exact core version. */
export type RegisteredCardSourceRead = (coreVersion: CardCoreVersion) => Promise<unknown>;

export type RegisteredCardSourceOriginalsReaderOptions = Readonly<{
  readSource: RegisteredCardSourceRead;
  /** The published single core of an exact version; defaults to the published CardManifests. */
  loadCore?: (coreVersion: unknown) => Promise<RegisteredCardCore>;
}>;

export type RegisteredCardSourceOriginalsReader = Readonly<{
  /**
   * The originals of one exact published core version. Rejects with
   * `UnsupportedCardCoreVersionError` for a version that is not published.
   * A source that cannot be read makes every original unavailable; that
   * result is not kept, so a later read retries.
   */
  load(coreVersion: unknown): Promise<RegisteredCardSourceOriginals>;
}>;

/** Reads, verifies and keeps the registered card source originals of each exact core version. */
export function createRegisteredCardSourceOriginalsReader(
  options: RegisteredCardSourceOriginalsReaderOptions,
): RegisteredCardSourceOriginalsReader {
  const loadCore = options.loadCore ?? loadPublishedCardCoreSnapshot;
  const kept = new Map<CardCoreVersion, RegisteredCardSourceOriginals>();

  const load = Effect.fn('card-data.load-source-originals')(function* (coreVersion: unknown) {
    const core = yield* portStep(() => loadCore(coreVersion));
    const known = kept.get(core.card.coreVersion);
    if (known?.cardManifestHash === core.cardManifestHash) return known;
    const rawSource = yield* portStep(() => options.readSource(core.card.coreVersion)).pipe(
      Effect.map((value): Readonly<{ value: unknown }> | null => ({ value })),
      // An unreadable source is a result, not a failure: every original is
      // then unavailable, which blocks each change that needs one, and the
      // next read retries because this result is not kept.
      Effect.catch(() => Effect.succeed(null)),
    );
    const originals = deriveRegisteredCardSourceOriginals(core, rawSource?.value);
    if (rawSource !== null) kept.set(core.card.coreVersion, originals);
    return originals;
  });

  return Object.freeze({
    load: (coreVersion: unknown) => runPromise(load(coreVersion)),
  });
}

/** The card originals document of one exact registered card, ready to be served. */
export type RegisteredCardOriginalsDocument = Readonly<{
  coreVersion: CardCoreVersion;
  cardManifestHash: SourceContentHash;
  /** Where the document is served, relative to the directory of all documents. */
  pathname: string;
  /** The document's exact canonical JSON. */
  json: string;
}>;

function documentOriginal(original: RegisteredCardSourceOriginal): CardOriginalV1 {
  return original.status === 'available'
    ? { status: 'available', kind: original.kind, content: original.content as Record<string, never> }
    : { status: 'unavailable', kind: original.kind, reason: original.reason };
}

const buildDocument = Effect.fn('card-data.build-originals-document')(function* (
  coreVersion: unknown,
  rawSource: unknown,
  loadCore: (coreVersion: unknown) => Promise<RegisteredCardCore>,
) {
  const core = yield* portStep(() => loadCore(coreVersion));
  const derived = deriveRegisteredCardSourceOriginals(core, rawSource);
  const json = encodeCardOriginalsDocument({
    coreVersion: derived.coreVersion,
    cardManifestHash: derived.cardManifestHash,
    originals: Object.fromEntries(Object.entries(derived.originals).map(([entryId, original]) => (
      [entryId, documentOriginal(original)] as const
    ))),
  });
  return Object.freeze({
    coreVersion: derived.coreVersion,
    cardManifestHash: derived.cardManifestHash,
    pathname: cardOriginalsDocumentPathname(derived.cardManifestHash),
    json,
  }) satisfies RegisteredCardOriginalsDocument;
});

/**
 * Encodes the verified registered card source originals of one exact card as
 * its card originals document (`@daoyuan/domain/card-manifest/originals`).
 * The bytes depend only on the published CardManifest and the source, so each
 * build yields the same document for the same card. Rejects with
 * `UnsupportedCardCoreVersionError` for a version that is not published.
 */
export function buildRegisteredCardOriginalsDocument(
  coreVersion: unknown,
  rawSource: unknown,
  options: Readonly<{ loadCore?: (coreVersion: unknown) => Promise<RegisteredCardCore> }> = {},
): Promise<RegisteredCardOriginalsDocument> {
  return runPromise(buildDocument(coreVersion, rawSource, options.loadCore ?? loadPublishedCardCoreSnapshot));
}
