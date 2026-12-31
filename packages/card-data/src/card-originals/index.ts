import { projectScriptEntryToObservedTavernHelperScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { CardBuiltinEntry, CardSourceType, SourceContentHash } from '@daoyuan/domain/card-manifest';
import {
  CARD_ORIGINALS_DOCUMENT_MAX_BYTES,
  cardOriginalsDocumentPathname,
  cardOriginalsPart,
  cardOriginalsPartPathname,
  decodeCardOriginalsPart,
  decodeCardOriginalsDocument,
  type CardOriginalV1,
  type CardOriginalsDocumentDataV1,
} from '@daoyuan/domain/card-manifest/originals';
import { isPublishedOriginalContent } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernObservableHashV1,
  workshopTavernObservedRegexSchemaV1,
} from '@daoyuan/domain/tavern';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import { canonicalJsonEquals, encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

/**
 * The pinned CardManifest selects immutable parts served by Workshop.
 * Preview and the Tavern host verify each requested original against its
 * own binding, independently of the server that supplied the document.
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

export function workshopCardOriginalsPartPublicPathname(cardManifestHash: SourceContentHash, part: string): string {
  return `${ZONE_PATHS.workshop.basePath}/${cardOriginalsPartPathname(cardManifestHash, part)}`;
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

/**
 * Why a card's originals could not be read. `network` includes a request the
 * browser blocked (CORS), which it does not tell apart; `http` states its
 * status; `invalid` is a document that is too large or does not decode;
 * `mismatch` is a document of another card.
 */
export type CardOriginalsLoadFailureReason = 'network' | 'timeout' | 'http' | 'invalid' | 'mismatch';

export class CardOriginalsLoadError extends Error {
  override readonly name = 'CardOriginalsLoadError';
  readonly _tag = 'CardOriginalsLoadError';
  readonly status: number | undefined;

  constructor(
    readonly reason: CardOriginalsLoadFailureReason,
    message: string,
    options: ErrorOptions & Readonly<{ status?: number }> = {},
  ) {
    super(message, options);
    this.status = options.status;
  }
}

/**
 * One read of a card's originals. A loaded entry without an original has no
 * published one, or one that did not prove itself. An unavailable read says
 * nothing about any entry and may succeed later.
 */
export type CardOriginalsLoad =
  | Readonly<{ status: 'loaded'; originals: VerifiedCardOriginals }>
  | Readonly<{ status: 'unavailable'; error: CardOriginalsLoadError }>;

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
      && await workshopTavernObservableHashV1(projectWorkshopTavernObservableV2ToV1(observable), digest) === binding.tavernObservableHash;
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
    return await workshopTavernObservableHashV1(projectWorkshopTavernRegexObservableV1(written), digest) === binding.tavernObservableHash;
  },
  async script(entry, content, digest) {
    const binding = entry.sourceBinding;
    if (content.name !== binding.sourceName || content.enabled !== entry.defaultEnabled) return false;
    const record = projectScriptEntryToObservedTavernHelperScriptV1(
      content as Parameters<typeof projectScriptEntryToObservedTavernHelperScriptV1>[0],
      binding.sourceId,
      entry.defaultEnabled,
    );
    return `sha256:${await digest(encodeCanonicalJsonBytes(record))}` === binding.contentHash;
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
  if (!isPublishedOriginalContent(entry.kind, original.content)) return null;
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
 * manifest. Fails for a document of another card or core version.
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
    throw new CardOriginalsLoadError('mismatch', 'Card originals belong to another card');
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
   * The verified originals of one exact card. A document that cannot be
   * downloaded, decoded or matched makes the read unavailable, and the next
   * load tries again. Small immutable parts may be reused across requests.
   */
  load(card: CardOriginalsCard): Promise<CardOriginalsLoad>;
}>;

/** Bound retained parts by their uncompressed UTF-8 size. A larger part is used only for the current read. */
const CACHE_BYTES = 2 * 1024 * 1024;
type Part = Readonly<{ document: CardOriginalsDocumentDataV1; byteLength: number }>;

/** Share decoded data, never a Cloudflare I/O promise across requests. */
export function createCardOriginalsPartCache() {
  const parts = new Map<string, Part>();
  let used = 0;
  return {
    get(path: string) {
      const found = parts.get(path);
      if (found) {
        parts.delete(path);
        parts.set(path, found);
      }
      return found?.document;
    },
    drop(path: string, document: CardOriginalsDocumentDataV1) {
      const part = parts.get(path);
      if (part?.document !== document) return;
      parts.delete(path);
      used -= part.byteLength;
    },
    put(path: string, document: CardOriginalsDocumentDataV1, byteLength: number) {
      if (byteLength > CACHE_BYTES || parts.has(path)) return;
      for (const [key, oldest] of parts) {
        if (used + byteLength <= CACHE_BYTES) break;
        parts.delete(key);
        used -= oldest.byteLength;
      }
      parts.set(path, { document, byteLength });
      used += byteLength;
    },
  };
}

const DOWNLOAD_TIMEOUT_MS = 60_000;

const TOO_LARGE = 'Card originals document is too large';

function decoding<T>(decode: () => T): T {
  try {
    return decode();
  } catch (cause) {
    throw new CardOriginalsLoadError('invalid', 'Card originals document cannot be decoded', { cause });
  }
}

async function downloadDocument(
  url: string,
  part: string | null,
  fetch: CardOriginalsFetch,
  timers: TimerPort,
): Promise<Part> {
  const controller = new AbortController();
  const deadline = timers.setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      throw new CardOriginalsLoadError('http', `Card originals document responded ${response.status}`, { status: response.status });
    }
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > CARD_ORIGINALS_DOCUMENT_MAX_BYTES) throw new CardOriginalsLoadError('invalid', TOO_LARGE);
    // Content-Length may be compressed. Bound the actual bytes as they
    // arrive, without holding another complete buffer alongside the text.
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let byteLength = 0;
    let json = '';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        byteLength += chunk.value.byteLength;
        if (byteLength > CARD_ORIGINALS_DOCUMENT_MAX_BYTES) throw new CardOriginalsLoadError('invalid', TOO_LARGE);
        json += decoding(() => decoder.decode(chunk.value, { stream: true }));
      }
      json += decoding(() => decoder.decode());
    } finally {
      reader.releaseLock();
    }
    const document = decoding(() => part === null ? decodeCardOriginalsDocument(json) : decodeCardOriginalsPart(json, part));
    return { document, byteLength };
  } catch (cause) {
    // Only the deadline aborts before this point.
    if (controller.signal.aborted) {
      throw new CardOriginalsLoadError('timeout', 'Card originals download timed out', { cause });
    }
    controller.abort();
    if (cause instanceof CardOriginalsLoadError) throw cause;
    throw new CardOriginalsLoadError('network', 'Card originals download failed', { cause });
  } finally {
    timers.clearTimeout(deadline);
  }
}

/** Download only the parts containing the requested targets and verify their published bindings. */
export function createWorkshopCardOriginalsReader(options: Readonly<{
  workshopOrigin: string;
  fetch: CardOriginalsFetch;
  digestSha256Hex: CardOriginalsDigest;
  /** The clock of the download deadline; the system's by default. */
  timers?: TimerPort;
}>): WorkshopCardOriginalsReader {
  const cache = createCardOriginalsPartCache();
  const pending = new Map<string, Promise<Part>>();
  const checks = new WeakMap<CardOriginalsDocumentDataV1, Map<string, Promise<WorkshopEntryPatchJson | null>>>();

  function read(url: string, part: string | null) {
    let task = pending.get(url);
    if (!task) {
      task = downloadDocument(url, part, options.fetch, options.timers ?? systemTimers)
        .finally(() => { pending.delete(url); });
      pending.set(url, task);
    }
    return task;
  }

  async function readPart(url: string, part: string) {
    try {
      return await read(url, part);
    } catch (error) {
      // An older Workshop deployment has no parts.
      if (error instanceof CardOriginalsLoadError && error.status === 404) return null;
      throw error;
    }
  }

  return Object.freeze({
    async load(card: CardOriginalsCard): Promise<CardOriginalsLoad> {
      const verified = new Map<string, WorkshopEntryPatchJson>();
      try {
        const groups = new Map<string, CardBuiltinEntry[]>();
        for (const entry of card.entries) {
          const part = cardOriginalsPart(entry);
          const group = groups.get(part) ?? [];
          group.push(entry);
          groups.set(part, group);
        }
        const parts = [...groups];
        for (let i = 0; i < parts.length; i += 4) {
          const batch = await Promise.all(parts.slice(i, i + 4).map(async ([part, entries]) => {
            const path = workshopCardOriginalsPartPublicPathname(card.cardManifestHash, part);
            let document = cache.get(path);
            if (!document) {
              const loaded = await readPart(new URL(path, options.workshopOrigin).href, part);
              if (!loaded) return null;
              document = loaded.document;
              if (document.cardManifestHash !== card.cardManifestHash || document.coreVersion !== card.coreVersion) {
                throw new CardOriginalsLoadError('mismatch', 'Card originals belong to another card');
              }
              cache.put(path, document, loaded.byteLength);
            }
            const known = checks.get(document) ?? new Map<string, Promise<WorkshopEntryPatchJson | null>>();
            checks.set(document, known);
            const result = await verifyRequestedOriginals({ ...card, entries }, document, options.digestSha256Hex, known);
            // A failed proof is not an immutable negative. A fresh read can
            // recover after a bad response or a temporary digest failure.
            if (entries.some(entry => !result.has(entry.entryId)
              && document.originals[entry.entryId]?.status !== 'unavailable')) {
              cache.drop(path, document);
            }
            return result;
          }));
          for (const result of batch) {
            if (!result) {
              // Never retain the full card.
              const legacy = await read(workshopCardOriginalsDocumentUrl(options.workshopOrigin, card.cardManifestHash), null);
              return {
                status: 'loaded',
                originals: await verifyCardOriginalsDocument(card, legacy.document, options.digestSha256Hex),
              };
            }
            for (const [id, value] of result) verified.set(id, value);
          }
        }
        return { status: 'loaded', originals: verified };
      } catch (error) {
        if (error instanceof CardOriginalsLoadError) return { status: 'unavailable', error };
        throw error;
      }
    },
  });
}
