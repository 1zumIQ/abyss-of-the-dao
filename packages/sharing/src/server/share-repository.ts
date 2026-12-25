import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import * as z from 'zod';
import { parseLocale, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { parseCanonicalIsoTimestamp } from '@daoyuan/schema/text';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/content/character/domain';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import {
  WORKSHOP_PACKAGE_ID_PATTERN,
  WORKSHOP_WIKI_ENTRY_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import {
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  WORKSHOP_RELEASE_VERSION_PATTERN,
  type Share,
} from '@daoyuan/sharing/domain';
import type { RedisStringStore } from '@daoyuan/redis/server';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;
export const SHARE_SCHEMA_VERSION = 3 as const;

/** A stored share: its subject and context, the sharer's language if known, and when it was made. */
export type SharePayload = Share & Pick<z.output<typeof shareDataSchemaV2>, 'locale' | 'createdAt'>;

export type ShareStore = {
  create(id: string, payload: SharePayload, ttlSeconds: number): Promise<boolean>;
  get(id: string): Promise<SharePayload | null>;
};

export type ShareReader = Pick<ShareStore, 'get'>;

type ShareRedisStore = Pick<RedisStringStore, 'get' | 'setIfAbsentWithExpiry'>;

/** The character shares of v2, frozen. */
const shareDataSchemaV2 = z.object({
  name: z.unknown(),
  version: z.unknown().optional(),
  rev: z.unknown().optional(),
  portrait: z.unknown().optional(),
  message: z.unknown().optional(),
  fragment: z.unknown().optional(),
  // Earlier v2 shares omit the preferred OG image locale and default to English.
  locale: z.unknown().optional(),
  createdAt: z.unknown(),
}).transform((raw, context) => {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : '';
  const version = normalizeVersionKey(raw.version);
  const rev = normalizeShareRev(raw.rev);
  if (!name) {
    context.addIssue({ code: 'custom', path: ['name'], message: 'Share name is required' });
  }
  if (parseCanonicalIsoTimestamp(createdAt) === null) {
    context.addIssue({ code: 'custom', path: ['createdAt'], message: 'Share timestamp must be canonical ISO' });
  }
  if (raw.version !== undefined && !version) {
    context.addIssue({ code: 'custom', path: ['version'], message: 'Share version is invalid' });
  }
  if (raw.rev !== undefined && !rev) {
    context.addIssue({ code: 'custom', path: ['rev'], message: 'Share revision is invalid' });
  }
  const portrait = normalizePortraitVariant(raw.portrait);
  const message = normalizeShareMessage(raw.message);
  const fragment = normalizeShareFragment(raw.fragment);
  // An unsupported language only loses the share its preferred image
  // language, never the share itself.
  const locale = parseLocale(raw.locale);
  return {
    name,
    ...(version ? { version } : {}),
    ...(rev ? { rev } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
    ...(locale ? { locale } : {}),
    createdAt,
  };
});

const recordShape = {
  locale: z.enum(SUPPORTED_LOCALES).optional(),
  createdAt: z.string().refine((value) => parseCanonicalIsoTimestamp(value) !== null, 'Share timestamp must be canonical ISO'),
};
/** Context whose reader leaves it as its author's app normalized it. */
const normalizedText = (normalize: (value: unknown) => string | undefined) => (
  z.string().refine((value) => normalize(value) === value).optional()
);
const message = normalizedText(normalizeShareMessage);
const fragment = normalizedText(normalizeShareFragment);
const packageId = z.string().regex(WORKSHOP_PACKAGE_ID_PATTERN);

const shareDataSchemaV3 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('character'),
    name: z.string().min(1),
    version: z.custom<VersionKey>((value) => normalizeVersionKey(value) === value),
    rev: z.union([z.literal(1), z.literal(2)]),
    portrait: z.custom<PortraitVariant>((value) => normalizePortraitVariant(value) === value).optional(),
    message,
    fragment,
    ...recordShape,
  }),
  z.object({
    kind: z.literal('wiki-entry'),
    entryKind: z.enum(['character', 'lore']),
    entryId: z.string().regex(WORKSHOP_WIKI_ENTRY_ID_PATTERN),
    message,
    fragment,
    ...recordShape,
  }),
  z.object({ kind: z.literal('package'), packageId, message, ...recordShape }),
  z.object({
    kind: z.literal('release'),
    packageId,
    version: z.string().regex(WORKSHOP_RELEASE_VERSION_PATTERN),
    message,
    ...recordShape,
  }),
]) satisfies z.ZodType<SharePayload>;
type ShareDataV3 = z.output<typeof shareDataSchemaV3>;

const shareEnvelopeV2 = createEnvelopeSchema(2, shareDataSchemaV2);

/** A character share keeps the v2 bytes an earlier reader still decodes; v2 rejects any other subject. */
export const sharePayloadCodec = createVersionedEnvelopeCodec({
  schemaVersion: SHARE_SCHEMA_VERSION,
  dataSchema: shareDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    shareEnvelopeV2,
    createEnvelopeSchema(SHARE_SCHEMA_VERSION, shareDataSchemaV3),
  ]),
  // Every v2 writer names a version, so a record without one is corrupt and v3 rejects it.
  migrate: ({ data }) => ({ kind: 'character', ...data, rev: data.fragment ? 2 : data.rev ?? 1 }) as ShareDataV3,
  downlevel: [{
    schemaVersion: 2,
    envelopeSchema: shareEnvelopeV2,
    lower: ({ kind: _kind, ...data }) => data,
  }],
});

/**
 * Shares kept in Redis. A stored share that cannot be read opens as an expired
 * one, because its link will never work again; `onUnreadable` hears why, so
 * corruption is not taken for expiry. One damaged share is opened again and
 * again, so an isolate reports it once per window and names no share.
 */
export function createRedisShareStore(
  redis: ShareRedisStore,
  onUnreadable: (error: Error, suppressedRecords: number) => void,
): ShareStore {
  const reportOnce = createRepeatedFailures<void>();
  return {
    create(id, payload, ttlSeconds) {
      return redis.setIfAbsentWithExpiry(
        shareKey(id),
        sharePayloadCodec.encode(payload),
        { seconds: ttlSeconds },
      );
    },
    get: (id) => runPromise(portStep(() => redis.get(shareKey(id))).pipe(Effect.map((stored) => {
      if (stored === null) return null;
      const share = sharePayloadCodec.safeDecode(stored);
      if (share.success) return share.data.data;
      reportOnce('unreadable', (suppressedRecords) => onUnreadable(share.error, suppressedRecords));
      return null;
    }))),
  };
}

export function createShareId(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(9)));
}

function shareKey(id: string): string {
  return `share:${id}`;
}
