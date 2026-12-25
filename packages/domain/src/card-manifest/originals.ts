import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { cardCoreVersionSchema } from '@daoyuan/content/versioning/card-identity';
import * as z from 'zod';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import { builtinEntryIdSchema, sourceContentHashSchema, type SourceContentHash } from './contracts';
import type { CardBuiltinEntry } from './single-core';

/**
 * The card originals document: the exact published original of every
 * built-in entry of one registered card, as published Entry Content, or why it
 * cannot be supplied. It is generated at build time from the registered card
 * source and served as an immutable, content-addressed static file, so every
 * consumer of a `replace` entry that targets a built-in entry reads the same
 * original without the multi-megabyte source. A consumer that cannot trust
 * the server verifies each original against its CardManifest entry before use.
 *
 * The document for one CardManifest hash never changes. A changed shape or a
 * changed derivation of the originals is a new schema version under a new
 * pathname version, never new bytes at an existing pathname.
 */
export const CARD_ORIGINALS_DOCUMENT_SCHEMA_VERSION = 1 as const;

/** The upper bound of one document's UTF-8 bytes; readers refuse a larger body before decoding. */
export const CARD_ORIGINALS_DOCUMENT_MAX_BYTES = 32 * 1024 * 1024;

/** The built-in entry kinds a v1 document states, frozen with this version: exactly the card's own. */
const CARD_ORIGINAL_KINDS_V1 = Object.freeze({
  worldbook: 'worldbook',
  character: 'character',
  regex: 'regex',
  script: 'script',
} as const satisfies { readonly [Kind in CardBuiltinEntry['kind']]: Kind });
const cardOriginalKindSchemaV1 = z.enum(CARD_ORIGINAL_KINDS_V1);

/**
 * Why a built-in entry's original cannot be supplied; the vocabulary of the
 * registered card source originals derivation, frozen with this version.
 */
export const cardOriginalUnavailableReasonSchemaV1 = z.enum([
  /** The registered card source could not be read or is not a card source. */
  'source-unavailable',
  /** The source has no record under the bound ID and name. */
  'source-entry-missing',
  /** The bound record is not the exact record the manifest binds. */
  'source-binding-mismatch',
  /** The manifest states no Tavern observable hash, or the record or its restored content observes another. */
  'observable-mismatch',
  /** No published Entry Content projects to the record. */
  'unrepresentable',
  /** The manifest's own `tavernRegex` is not the Regex the source binds. */
  'manifest-regex-mismatch',
]);

const cardOriginalSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('available'),
    kind: cardOriginalKindSchemaV1,
    /** Published Entry Content of the current Entry Content version; each reader validates it for its kind. */
    content: z.record(z.string(), z.json()),
  }),
  z.strictObject({
    status: z.literal('unavailable'),
    kind: cardOriginalKindSchemaV1,
    reason: cardOriginalUnavailableReasonSchemaV1,
  }),
]);

export const cardOriginalsDocumentDataSchemaV1 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  /** The published CardManifest hash whose source bindings verified the originals. */
  cardManifestHash: sourceContentHashSchema,
  /** Every built-in entry of the card, keyed by stable entry ID. */
  originals: z.record(builtinEntryIdSchema, cardOriginalSchemaV1),
});

/** The complete document's original format: Envelope v1 of the data above. */
export const cardOriginalsDocumentCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: CARD_ORIGINALS_DOCUMENT_SCHEMA_VERSION,
  dataSchema: cardOriginalsDocumentDataSchemaV1,
});

export type CardOriginalUnavailableReason = z.infer<typeof cardOriginalUnavailableReasonSchemaV1>;
export type CardOriginalV1 = z.infer<typeof cardOriginalSchemaV1>;
export type CardOriginalsDocumentDataV1 = z.infer<typeof cardOriginalsDocumentDataSchemaV1>;

/**
 * The document's exact bytes: the RFC 8785 canonical JSON of its Envelope, so
 * one card always yields byte-identical documents.
 */
export function encodeCardOriginalsDocument(data: CardOriginalsDocumentDataV1): string {
  return canonicalizeJson(cardOriginalsDocumentCodec.encode(data));
}

/** Decodes a document; throws on any other shape or version. */
export function decodeCardOriginalsDocument(json: string): CardOriginalsDocumentDataV1 {
  return cardOriginalsDocumentCodec.decodeJson(json).data;
}

/**
 * The content-addressed pathname of the document of one published
 * CardManifest, relative to the directory the documents are served from.
 * Its version segment is the document's schema version.
 */
export function cardOriginalsDocumentPathname(cardManifestHash: SourceContentHash): string {
  const hash = sourceContentHashSchema.parse(cardManifestHash);
  return `cards/originals/v${CARD_ORIGINALS_DOCUMENT_SCHEMA_VERSION}/${hash.slice('sha256:'.length)}.json`;
}

/**
 * A separate immutable resource groups originals by source binding. The verified manifest is the index: no
 * second lookup or mutable mapping stands between an entry and its file.
 * Keep this partition rule stable for the lifetime of the immutable URLs.
 */
const partSchema = z.string().regex(/^(?:pool|characters|worldbook-[a-f0-9]|(?:script|regex)-[a-f0-9]{64})$/);
export const cardOriginalsPartCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: cardOriginalsDocumentDataSchemaV1.extend({ part: partSchema }),
});

export function cardOriginalsPart(entry: CardBuiltinEntry): string {
  const hash = entry.sourceBinding.contentHash.slice('sha256:'.length);
  switch (entry.kind) {
    case 'character': return 'characters';
    case 'worldbook': return `worldbook-${hash[0]}`;
    case 'script': return `script-${hash}`;
    case 'regex': return WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.some(
      member => member.sourceEntryId === entry.entryId,
    ) ? 'pool' : `regex-${hash}`;
  }
}

export function cardOriginalsPartPathname(cardManifestHash: SourceContentHash, part: string): string {
  const hash = sourceContentHashSchema.parse(cardManifestHash).slice('sha256:'.length);
  return `cards/original-parts/v1/${hash}/${partSchema.parse(part)}.json`;
}

export function encodeCardOriginalsPart(data: CardOriginalsDocumentDataV1, part: string): string {
  return canonicalizeJson(cardOriginalsPartCodec.encode({ ...data, part }));
}

export function decodeCardOriginalsPart(json: string, part: string): CardOriginalsDocumentDataV1 {
  const { data } = cardOriginalsPartCodec.decodeJson(json);
  if (data.part !== part) throw new TypeError('Card originals part identity mismatch');
  return data;
}
