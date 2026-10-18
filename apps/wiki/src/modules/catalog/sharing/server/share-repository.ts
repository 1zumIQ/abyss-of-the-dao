import 'server-only';

import { z } from 'zod';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/catalog/character/domain';
import {
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareRev,
} from '@/modules/catalog/sharing/domain';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStringStore,
} from '@/platform/redis/server';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;
export const SHARE_SCHEMA_VERSION = 2 as const;

export type SharePayload = {
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  portrait?: PortraitVariant;
  message?: string;
  fragment?: string;
  createdAt: string;
};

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
  createdAt: z.unknown(),
}).transform((raw, context): SharePayload => {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : '';
  const createdAtMs = Date.parse(createdAt);
  const version = normalizeVersionKey(raw.version);
  const rev = normalizeShareRev(raw.rev);
  if (!name) {
    context.addIssue({ code: 'custom', path: ['name'], message: 'Share name is required' });
  }
  if (!Number.isFinite(createdAtMs) || new Date(createdAtMs).toISOString() !== createdAt) {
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
  return {
    name,
    ...(version ? { version } : {}),
    ...(rev ? { rev } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
    createdAt,
  };
});

const currentShareEnvelopeSchema = createEnvelopeSchema(SHARE_SCHEMA_VERSION, shareDataSchema);
const legacyShareEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
}).loose().transform((legacy, context) => {
  const parsed = shareDataSchema.safeParse(legacy);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
    return z.NEVER;
  }
  return { schemaVersion: 1 as const, data: parsed.data };
});

export const sharePayloadCodec = createVersionedEnvelopeCodec({
  schemaVersion: SHARE_SCHEMA_VERSION,
  dataSchema: shareDataSchema,
  persistedSchema: z.union([legacyShareEnvelopeSchema, currentShareEnvelopeSchema]),
  migrate: (persisted) => persisted.data,
});

export function createRedisShareStore(redis: ShareRedisStore): ShareStore {
  return {
    create(id, payload, ttlSeconds) {
      return redis.setIfAbsentWithExpiry(
        shareKey(id),
        sharePayloadCodec.encode(payload),
        { seconds: ttlSeconds },
      );
    },
    async get(id) {
      return parseStoredSharePayload(await redis.get(shareKey(id)));
    },
  };
}

let defaultStore: ShareStore | undefined;

function getDefaultStore(): ShareStore {
  if (!defaultStore) {
    const redis = createUpstashRedisStore(readRedisRestConfig());
    defaultStore = createRedisShareStore(redis);
  }
  return defaultStore;
}

export const defaultShareStore: ShareStore = {
  create(id, payload, ttlSeconds) {
    return getDefaultStore().create(id, payload, ttlSeconds);
  },
  get(id) {
    return getDefaultStore().get(id);
  },
};

export function readStoredSharePayload(
  id: string,
  store: ShareReader = defaultShareStore,
): Promise<SharePayload | null> {
  return store.get(id);
}

export function parseStoredSharePayload(value: unknown): SharePayload | null {
  const parsed = sharePayloadCodec.safeDecode(value);
  return parsed.success ? parsed.data.data : null;
}

export function createShareId(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function shareKey(id: string): string {
  return `share:${id}`;
}
