import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { z } from 'zod';
import { parseLocale } from '@daoyuan/i18n/core';
import { parseCanonicalIsoTimestamp } from '@daoyuan/schema/text';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { normalizePortraitVariant } from '@daoyuan/content/character/domain';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import {
  normalizeShareFragment,
  normalizeShareLandingPayload,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareLandingPayload,
} from '@daoyuan/sharing/domain';
import type { RedisStringStore } from '@daoyuan/redis/server';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;
export const SHARE_SCHEMA_VERSION = 2 as const;

/** A stored share: its landing, the sharer's language if known, and when it was made. */
export type SharePayload = ShareLandingPayload & Pick<z.output<typeof shareDataSchema>, 'locale' | 'createdAt'>;

export type ShareStore = {
  create(id: string, payload: SharePayload, ttlSeconds: number): Promise<boolean>;
  get(id: string): Promise<SharePayload | null>;
};

export type ShareReader = Pick<ShareStore, 'get'>;

type ShareRedisStore = Pick<RedisStringStore, 'get' | 'setIfAbsentWithExpiry'>;

const shareDataSchema = z.object({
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

export const sharePayloadCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: SHARE_SCHEMA_VERSION,
  dataSchema: shareDataSchema,
});

/**
 * Shares kept in Redis. A stored share that cannot be read opens as an expired
 * one, because its link will never work again; `onUnreadable` hears why, so
 * corruption is not taken for expiry.
 */
export function createRedisShareStore(
  redis: ShareRedisStore,
  onUnreadable: (error: Error) => void,
): ShareStore {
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
      const share = readStoredShare(stored);
      if (!(share instanceof Error)) return share;
      onUnreadable(share);
      return null;
    }))),
  };
}

/** The share that stored bytes hold, or why they hold none. */
export function readStoredShare(value: unknown): SharePayload | Error {
  const parsed = sharePayloadCodec.safeDecode(value);
  if (!parsed.success) return parsed.error;
  const { locale, createdAt, ...stored } = parsed.data.data;
  // Every v2 writer names a version, so a record without one is corrupt.
  const landing = normalizeShareLandingPayload(stored);
  if (!landing) return new TypeError('The stored share names no landing');
  return { ...landing, ...(locale ? { locale } : {}), createdAt };
}

export function createShareId(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(9)));
}

function shareKey(id: string): string {
  return `share:${id}`;
}
