import 'server-only';

import { buildWorkshopBundleReleases } from '@daoyuan/card-data/bundle-releases';
import { bundledReleases } from '@daoyuan/content/workshop-identity';
import type { CardOriginalsDocumentDataV1 } from '@daoyuan/domain/card-manifest/originals';
import { env } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';

import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { createCardOriginalsPartCache, verifyCardOriginal, workshopCardOriginalsPartPublicPathname } from '@daoyuan/card-data/card-originals';
import {
  UnsupportedCardCoreVersionError,
  loadPublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { isCardCoreEntry, type SourceContentHash } from '@daoyuan/domain/card-manifest';
import {
  CARD_ORIGINALS_DOCUMENT_MAX_BYTES,
  cardOriginalsPart,
  decodeCardOriginalsPart,
} from '@daoyuan/domain/card-manifest/originals';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

/**
 * The exact published original of one built-in entry of a registered card, as
 * Entry Content, or why it cannot be supplied. An unavailable original blocks
 * every change that needs it; it is never guessed.
 */
export type WorkshopCoreOriginal =
  | Readonly<{ status: 'available'; kind: WorkshopEntryKind; content: WorkshopEntryPatchJson }>
  | Readonly<{ status: 'unavailable'; reason: string }>;

export type WorkshopCoreOriginalRequest = Readonly<{
  /** The exact registered card (core) version. */
  coreVersion: string;
  /** The built-in entry's stable ID. */
  entryId: string;
}>;

/**
 * The stable reason codes of an unavailable original: the card originals
 * document's own reasons (`CardOriginalUnavailableReason`), and the reader's
 * for a request no published card answers.
 */
export const WORKSHOP_CORE_ORIGINAL_READER_REASONS = Object.freeze({
  /** The core version has no published CardManifest. */
  unpublishedCore: 'core-version-unpublished',
  /** The exact card has no built-in entry with this ID. */
  unknownEntry: 'entry-missing',
});

/** The deployment's static assets, as the Worker's `ASSETS` binding serves them. */
type StaticAssets = Readonly<{ fetch(request: Request): Promise<Response> }>;

/** A card originals document the deployment should hold cannot be read; a later read retries. */
class WorkshopCoreOriginalsDocumentError extends Error {
  override readonly name = 'WorkshopCoreOriginalsDocumentError';
}

/**
 * Where the Worker reads the static document; the host is never contacted,
 * the binding serves its own assets by path.
 */
const ASSET_ORIGIN = 'https://workshop-assets.invalid';

const readStaticDocument = Effect.fn('workshop.core-originals.read-static-document')(function* (
  assets: StaticAssets,
  path: string,
) {
  const url = new URL(path, ASSET_ORIGIN);
  const response = yield* portStep(() => assets.fetch(new Request(url)));
  if (!response.ok) {
    return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(
      `The card originals document at ${path} responded ${response.status}`,
    ));
  }
  const bytes = new Uint8Array(yield* portStep(() => response.arrayBuffer()));
  if (bytes.byteLength > CARD_ORIGINALS_DOCUMENT_MAX_BYTES) {
    return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(
      `The card originals document at ${path} is too large`,
    ));
  }
  return bytes;
});

const documents = createCardOriginalsPartCache();

const readDocument = Effect.fn('workshop.core-originals.read-document')(function* (
  coreVersion: string,
  cardManifestHash: SourceContentHash,
  part: string,
  path: string,
) {
  const known = documents.get(path);
  if (known !== undefined) return known;
  const assets = (env as Partial<Readonly<{ ASSETS: StaticAssets }>>).ASSETS;
  if (assets === undefined) {
    return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(
      'The deployment has no static assets binding to read card originals documents from',
    ));
  }
  const bytes = yield* readStaticDocument(assets, path);
  const document = yield* Effect.try({
    try: () => decodeCardOriginalsPart(new TextDecoder('utf-8', { fatal: true }).decode(bytes), part),
    catch: (cause) => new WorkshopCoreOriginalsDocumentError(
      `The card originals document of ${cardManifestHash} has an invalid part`,
      { cause },
    ),
  });
  if (document.coreVersion !== coreVersion || document.cardManifestHash !== cardManifestHash) {
    return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(
      `The card originals document of ${cardManifestHash} belongs to another card`,
    ));
  }
  documents.put(path, document, bytes.byteLength);
  return document;
});

// In-flight asset I/O belongs to one validation run or Script Review step.
export type CoreDocumentReads = Map<string, ReturnType<typeof readDocument>>;

const readOriginal = Effect.fn('workshop.core-originals.read-original')(function* (
  request: WorkshopCoreOriginalRequest,
  reads?: CoreDocumentReads,
) {
  const core = yield* portStep(() => loadPublishedCardCoreSnapshot(request.coreVersion)).pipe(
    Effect.catch((error) => (
      error instanceof UnsupportedCardCoreVersionError ? Effect.succeed(null) : Effect.fail(error)
    )),
  );
  if (core === null) {
    return { status: 'unavailable', reason: WORKSHOP_CORE_ORIGINAL_READER_REASONS.unpublishedCore } as const;
  }
  const entry = workshopEntriesById(core.card.entries).get(request.entryId);
  if (entry === undefined || !isCardCoreEntry(core.card.coreVersion, entry)) {
    return { status: 'unavailable', reason: WORKSHOP_CORE_ORIGINAL_READER_REASONS.unknownEntry } as const;
  }
  const { cardManifestHash: hash } = core;
  const part = cardOriginalsPart(entry);
  const path = workshopCardOriginalsPartPublicPathname(hash, part);
  let load = reads?.get(path);
  if (!load) {
    load = readDocument(core.card.coreVersion, hash, part, path);
    if (reads) {
      load = yield* Effect.cached(load.pipe(Effect.ensuring(Effect.sync(() => { reads.delete(path); }))));
      reads.set(path, load);
    }
  }
  const document = yield* load;
  const original = Object.hasOwn(document.originals, entry.entryId) ? document.originals[entry.entryId] : undefined;
  if (original === undefined || original.kind !== entry.kind) {
    return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(
      `The card originals document of ${core.cardManifestHash} does not state ${entry.entryId}`,
    ));
  }
  if (original.status === 'unavailable') return { status: 'unavailable', reason: original.reason } as const;
  const content = yield* portStep(() => verifyCardOriginal(entry, original, digestSha256Hex));
  return content === null
    ? { status: 'unavailable', reason: 'source-binding-mismatch' } as const
    : { status: 'available', kind: entry.kind, content } as const;
});

/**
 * Reads a built-in entry's original from the card originals document of the
 * exact core version: in the deployed Worker the static asset the build
 * shipped, read through the `ASSETS` binding and kept per isolate. Every
 * server-side replacement reader (authoring, validation, Review and Script
 * Review) takes core originals from here. An unavailable original names a
 * stable reason code. Rejects when the document cannot be read, so a caller
 * retries instead of treating the original as missing.
 */
export function readWorkshopCoreOriginal(
  request: WorkshopCoreOriginalRequest,
  reads?: CoreDocumentReads,
): Promise<WorkshopCoreOriginal> {
  return runPromise(readOriginal(request, reads));
}

/** Resolve the fixed entry identities only after verifying this deployment's distribution. */
export const readBundleRelease = Effect.fn('workshop.bundle.read-release')(function* (packageId: string) {
  const bundle = bundledReleases.find(item => item.packageId === packageId);
  if (!bundle) throw new WorkshopCoreOriginalsDocumentError('Unknown preinstalled package');
  const core = yield* portStep(() => loadPublishedCardCoreSnapshot(bundle.version));
  const { cardManifestHash } = core;
  const originals: CardOriginalsDocumentDataV1['originals'] = {};
  for (const entry of core.card.entries) {
    const source = entry.sourceBinding;
    if (source.sourceType !== 'worldbook' || !bundle.uids.includes(source.sourceId)) continue;
    const part = cardOriginalsPart(entry);
    const path = workshopCardOriginalsPartPublicPathname(cardManifestHash, part);
    const document = yield* readDocument(bundle.version, cardManifestHash, part, path);
    const original = document.originals[entry.entryId];
    if (!original || !(yield* portStep(() => verifyCardOriginal(entry, original, digestSha256Hex)))) {
      return yield* Effect.fail(new WorkshopCoreOriginalsDocumentError(`Invalid bundled original for ${entry.entryId}`));
    }
    originals[entry.entryId] = original;
  }
  const [release] = buildWorkshopBundleReleases(core, { coreVersion: bundle.version, cardManifestHash, originals }, packageId);
  if (!release) throw new WorkshopCoreOriginalsDocumentError('Missing preinstalled package');
  return release;
});
