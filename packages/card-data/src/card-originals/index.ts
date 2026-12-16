import { projectScriptEntryToObservedTavernHelperScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { CardBuiltinEntry, CardSourceType, SourceContentHash } from '@daoyuan/domain/card-manifest';
import {
  CARD_ORIGINALS_DOCUMENT_MAX_BYTES,
  cardOriginalsDocumentPathname,
  decodeCardOriginalsDocument,
  type CardOriginalV1,
  type CardOriginalsDocumentDataV1,
} from '@daoyuan/domain/card-manifest/originals';
import {
  workshopPatchedEntryContentSchema,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernObservableHashPayloadV1,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservableEntryV1,
} from '@daoyuan/domain/tavern';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import { canonicalJsonEquals, canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

/**
 * Browser-side reading of card originals documents
 * (`@daoyuan/domain/card-manifest/originals`). The Workshop build serves one
 * document per published CardManifest as a static file; Preview and the
 * Tavern host download it and accept an original only after it proves itself
 * against the signed or shipped CardManifest entry, so a document never has to
 * be trusted.
 */

/**
 * The public pathname of one card's originals document on the Workshop
 * origin: the Workshop zone's base path followed by the document's
 * content-addressed pathname. This is the one place that names where the
 * documents are served; the Workshop build writes them to the same path below
 * its public directory, and its server reads them back from there.
 */
export function workshopCardOriginalsDocumentPublicPathname(cardManifestHash: SourceContentHash): string {
  return `${ZONE_PATHS.workshop.basePath}/${cardOriginalsDocumentPathname(cardManifestHash)}`;
}

/** The absolute URL of one card's originals document on a Workshop origin. */
export function workshopCardOriginalsDocumentUrl(
  workshopOrigin: string,
  cardManifestHash: SourceContentHash,
): string {
  return new URL(workshopCardOriginalsDocumentPublicPathname(cardManifestHash), new URL(workshopOrigin).origin).href;
}

/** Port: the lowercase hex SHA-256 digest of bytes, from the runtime's own implementation. */
export type CardOriginalsDigest = (bytes: Uint8Array) => Promise<string>;

/** The exact registered card whose originals are read: its published hash and built-in entries. */
export type CardOriginalsCard = Readonly<{
  coreVersion: string;
  cardManifestHash: SourceContentHash;
  entries: readonly CardBuiltinEntry[];
}>;

/** The verified originals of one card, as published Entry Content by stable entry ID; an absent entry has none. */
export type VerifiedCardOriginals = ReadonlyMap<string, WorkshopEntryPatchJson>;

const EMPTY_ORIGINALS: VerifiedCardOriginals = new Map();
const utf8Encoder = new TextEncoder();

async function observableHash(
  entry: WorkshopTavernObservableEntryV1,
  digest: CardOriginalsDigest,
): Promise<string> {
  const payload = canonicalizeJson(workshopTavernObservableHashPayloadV1(entry));
  return `sha256:${await digest(utf8Encoder.encode(payload))}`;
}

type BuiltinEntryOfSource<T extends CardSourceType> = Extract<
  CardBuiltinEntry,
  Readonly<{ sourceBinding: Readonly<{ sourceType: T }> }>
>;

type PublishedWorldbook = Parameters<typeof projectWorkshopDymodWorldbookToTavernV2>[0];
type PublishedRegex = Parameters<typeof projectWorkshopDymodRegexToTavernV2>[0];

/**
 * How an original of each source type proves itself. Its identity must be the
 * binding's, its switch the manifest default, and the record the Tavern host
 * would write from it must observe the behavior the binding's
 * `tavernObservableHash` names, hashed exactly as the host hashes a captured
 * record. Scripts bind the complete normalized Helper record by contentHash.
 */
const VERIFY_SOURCE: { readonly [T in CardSourceType]: (
  entry: BuiltinEntryOfSource<T>,
  content: Readonly<Record<string, unknown>>,
  digest: CardOriginalsDigest,
) => Promise<boolean> } = {
  async worldbook(entry, content, digest) {
    const binding = entry.sourceBinding;
    const worldbook = content.worldbook as PublishedWorldbook & Readonly<{ id: unknown; comment: unknown }>;
    if (
      binding.tavernObservableHash === undefined
      || worldbook.id !== binding.sourceId
      || worldbook.comment !== binding.sourceName
      || worldbook.enabled !== entry.defaultEnabled
    ) {
      return false;
    }
    const written = {
      ...projectWorkshopDymodWorldbookToTavernV2(worldbook, binding.sourceName, entry.defaultEnabled),
      uid: binding.sourceId,
    };
    const observable = projectWorkshopTavernWorldbookObservableV2(written);
    return observable.kind === 'worldbook'
      && await observableHash(projectWorkshopTavernObservableV2ToV1(observable), digest) === binding.tavernObservableHash;
  },
  async regex(entry, content, digest) {
    const binding = entry.sourceBinding;
    if (
      binding.tavernObservableHash === undefined
      || content.id !== binding.sourceId
      || content.scriptName !== binding.sourceName
      || content.disabled !== !entry.defaultEnabled
    ) {
      return false;
    }
    // The manifest states the Tavern original of some Regex outright.
    if (entry.tavernRegex !== undefined && !canonicalJsonEquals(
      projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: entry.tavernRegex }),
      content,
    )) {
      return false;
    }
    const written = workshopTavernObservedRegexSchemaV1.parse(projectWorkshopDymodRegexToTavernV2(
      content as unknown as PublishedRegex,
      binding.sourceName,
      binding.sourceId,
      entry.defaultEnabled,
    ));
    return await observableHash(projectWorkshopTavernRegexObservableV1(written), digest) === binding.tavernObservableHash;
  },
  async script(entry, content, digest) {
    const binding = entry.sourceBinding;
    if (content.name !== binding.sourceName || content.enabled !== entry.defaultEnabled) return false;
    const record = projectScriptEntryToObservedTavernHelperScriptV1(
      content as Parameters<typeof projectScriptEntryToObservedTavernHelperScriptV1>[0],
      binding.sourceId,
      entry.defaultEnabled,
    );
    return `sha256:${await digest(utf8Encoder.encode(canonicalizeJson(record)))}` === binding.contentHash;
  },
};

/**
 * One built-in entry's original from a document, or null unless it is
 * available, of the entry's kind, valid published Entry Content and proves
 * itself against the entry's source binding.
 */
export async function verifyCardOriginal(
  entry: CardBuiltinEntry,
  original: CardOriginalV1 | undefined,
  digest: CardOriginalsDigest,
): Promise<WorkshopEntryPatchJson | null> {
  if (original?.status !== 'available' || original.kind !== entry.kind) return null;
  const parsed = workshopPatchedEntryContentSchema(entry.kind, 'published')
    .safeParse(original.content);
  if (!parsed.success) return null;
  const verify = VERIFY_SOURCE[entry.sourceBinding.sourceType] as (
    entry: CardBuiltinEntry,
    content: Readonly<Record<string, unknown>>,
    digest: CardOriginalsDigest,
  ) => Promise<boolean>;
  try {
    return await verify(entry, original.content, digest) ? original.content as WorkshopEntryPatchJson : null;
  } catch {
    // Content no Tavern record projects to proves nothing.
    return null;
  }
}

/**
 * Every original of a document that proves itself against the card's
 * manifest. A document of another card or core version proves nothing.
 */
export function verifyCardOriginalsDocument(
  card: CardOriginalsCard,
  document: CardOriginalsDocumentDataV1,
  digest: CardOriginalsDigest,
): Promise<VerifiedCardOriginals> {
  return verifyRequestedOriginals(card, document, digest, new Map());
}

async function verifyRequestedOriginals(
  card: CardOriginalsCard,
  document: CardOriginalsDocumentDataV1,
  digest: CardOriginalsDigest,
  checks: Map<string, Promise<WorkshopEntryPatchJson | null>>,
): Promise<VerifiedCardOriginals> {
  if (document.coreVersion !== card.coreVersion || document.cardManifestHash !== card.cardManifestHash) {
    return EMPTY_ORIGINALS;
  }
  const verified = new Map<string, WorkshopEntryPatchJson>();
  for (const entry of card.entries) {
    const original = Object.hasOwn(document.originals, entry.entryId) ? document.originals[entry.entryId] : undefined;
    const check = checks.get(entry.entryId) ?? verifyCardOriginal(entry, original, digest);
    checks.set(entry.entryId, check);
    const content = await check;
    if (content !== null) verified.set(entry.entryId, content);
  }
  return verified;
}

/** Port: a `fetch` of the runtime that downloads the document. */
export type CardOriginalsFetch = (url: string, init: RequestInit) => Promise<Response>;

export type WorkshopCardOriginalsReader = Readonly<{
  /**
   * The verified originals of one exact card. Never rejects: a document that
   * cannot be downloaded, decoded or matched yields no originals, and the
   * next load tries again. A verified result is kept, since the document of
   * one CardManifest hash never changes.
   */
  load(card: CardOriginalsCard): Promise<VerifiedCardOriginals>;
}>;

/** How long one download may take before it reads as no originals; the next load tries again. */
const DOWNLOAD_TIMEOUT_MS = 60_000;

async function downloadDocument(
  url: string,
  fetch: CardOriginalsFetch,
  timers: TimerPort,
): Promise<CardOriginalsDocumentDataV1> {
  // A stalled download must not hold the import or apply that waits for it.
  const controller = new AbortController();
  const deadline = timers.setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    return await readDocumentResponse(await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    }));
  } finally {
    timers.clearTimeout(deadline);
  }
}

async function readDocumentResponse(response: Response): Promise<CardOriginalsDocumentDataV1> {
  if (!response.ok) throw new Error(`Card originals document responded ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > CARD_ORIGINALS_DOCUMENT_MAX_BYTES) throw new Error('Card originals document is too large');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > CARD_ORIGINALS_DOCUMENT_MAX_BYTES) throw new Error('Card originals document is too large');
  return decodeCardOriginalsDocument(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

/**
 * Downloads card originals documents from one Workshop origin and verifies
 * them against each card's manifest entries.
 */
export function createWorkshopCardOriginalsReader(options: Readonly<{
  workshopOrigin: string;
  fetch: CardOriginalsFetch;
  digestSha256Hex: CardOriginalsDigest;
  /** The clock of the download deadline; the system's by default. */
  timers?: TimerPort;
}>): WorkshopCardOriginalsReader {
  const timers = options.timers ?? systemTimers;
  const kept = new Map<string, {
    document: Promise<CardOriginalsDocumentDataV1>;
    checks: Map<string, Promise<WorkshopEntryPatchJson | null>>;
  }>();
  return Object.freeze({
    async load(card: CardOriginalsCard): Promise<VerifiedCardOriginals> {
      const key = card.cardManifestHash;
      let cached = kept.get(key);
      try {
        if (!cached) {
          const url = workshopCardOriginalsDocumentUrl(options.workshopOrigin, key);
          cached = { document: downloadDocument(url, options.fetch, timers), checks: new Map() };
          kept.set(key, cached);
        }
        const originals = await verifyRequestedOriginals(card, await cached.document, options.digestSha256Hex, cached.checks);
        if (originals === EMPTY_ORIGINALS && kept.get(key) === cached) kept.delete(key);
        return originals;
      } catch {
        if (kept.get(key) === cached) kept.delete(key);
        return EMPTY_ORIGINALS;
      }
    },
  });
}
