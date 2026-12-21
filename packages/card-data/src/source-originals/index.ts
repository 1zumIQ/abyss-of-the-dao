import 'server-only';

import { createHash } from 'node:crypto';
import { cardBundles, compileDirectory, directoryUids } from '@daoyuan/card-data/bundles';
import { workshopTextBody } from '@daoyuan/domain/entry-patch';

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
  cardOriginalsPart,
  encodeCardOriginalsPart,
  encodeCardOriginalsDocument,
  type CardOriginalV1,
} from '@daoyuan/domain/card-manifest/originals';
import {
  workshopPatchedEntryContentSchema,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  builtinScriptOriginal,
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import {
  builtinWorldbookIdentity, projectTavernOriginalToWorkshopEntryContent,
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
export type RegisteredCardSourceOriginalUnavailableReason = import('@daoyuan/domain/card-manifest/originals').CardOriginalUnavailableReason;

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
        identity: builtinWorldbookIdentity(binding.sourceId, binding.sourceName, entry.defaultEnabled),
      });
    });
    if (content === null) return { unavailable: 'unrepresentable' };
    if (!sameObservable('worldbook', binding, content.worldbook)) return { unavailable: 'observable-mismatch' };
    return { content };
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
    return { content };
  },
  // A script has no observable hash: its binding names the record Tavern
  // Helper loads, and its body is that record without the host ID. The body
  // is the original only when projecting it back yields the record again.
  script(entry, records) {
    const { sourceBinding: binding } = entry;
    const record = records.scripts.get(binding.sourceId);
    if (record?.name !== binding.sourceName) return { unavailable: 'source-entry-missing' };
    if (!sameRecord(record, binding)) return { unavailable: 'source-binding-mismatch' };
    const content = builtinScriptOriginal(record, entry.defaultEnabled);
    if (!canonicalJsonEquals(
      restored(() => projectScriptEntryToObservedTavernHelperScriptV1(content, record.id, content.enabled)),
      record,
    )) return { unavailable: 'unrepresentable' };
    return { content: content as WorkshopEntryPatchJson };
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
  if (!workshopPatchedEntryContentSchema(entry.kind, 'published')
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

/** The card originals document of one exact registered card, ready to be served. */
export type RegisteredCardOriginalsDocument = Readonly<{
  coreVersion: CardCoreVersion;
  cardManifestHash: SourceContentHash;
  /** Where the document is served, relative to the directory of all documents. */
  pathname: string;
  /** The document's exact canonical JSON. */
  json: string;
  parts: ReadonlyMap<string, string>;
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
  const data = {
    coreVersion: derived.coreVersion,
    cardManifestHash: derived.cardManifestHash,
    originals: Object.fromEntries(Object.entries(derived.originals).map(([entryId, original]) => (
      [entryId, documentOriginal(original)] as const
    ))),
  };
  if (core.card.preinstalledDlcs) {
    const members = new Set(core.card.preinstalledDlcs.flatMap(dlc => dlc.memberEntryIds));
    const enabled = new Set<number>();
    for (const { entryId, sourceBinding } of core.card.entries) {
      if (!members.has(entryId)) continue;
      if (data.originals[entryId]?.status !== 'available') {
        throw new Error(`Missing built-in DLC original ${entryId}`);
      }
      if (sourceBinding.sourceType === 'worldbook') enabled.add(sourceBinding.sourceId);
    }
    // Directories list Worldbook DLC members; a card with only Regex DLCs has none to filter.
    const directories = cardBundles(derived.coreVersion).some(bundle => bundle.uids.length)
      ? Object.keys(directoryUids) as (keyof typeof directoryUids)[] : [];
    for (const kind of directories) {
      const definition = core.card.entries.find(({ sourceBinding }) =>
        sourceBinding.sourceType === 'worldbook' && sourceBinding.sourceId === directoryUids[kind]);
      const original = definition && derived.original(definition.entryId);
      const body = original?.status === 'available' && workshopTextBody(original.content);
      if (!body || compileDirectory(kind, body)?.(enabled) !== body) {
        throw new Error(`Cannot reconstruct the ${kind} directory of ${derived.coreVersion}`);
      }
    }
  }
  const groups = new Map<string, Record<string, CardOriginalV1>>();
  for (const entry of core.card.entries) {
    const part = cardOriginalsPart(entry);
    const group = groups.get(part) ?? {};
    group[entry.entryId] = data.originals[entry.entryId]!;
    groups.set(part, group);
  }
  return Object.freeze({
    coreVersion: derived.coreVersion,
    cardManifestHash: derived.cardManifestHash,
    pathname: cardOriginalsDocumentPathname(derived.cardManifestHash),
    json: encodeCardOriginalsDocument(data),
    parts: new Map(Array.from(groups, ([part, originals]) => [
      part, encodeCardOriginalsPart({ ...data, originals }, part),
    ])),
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
