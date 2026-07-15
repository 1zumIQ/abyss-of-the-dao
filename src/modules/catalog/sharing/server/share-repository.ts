import 'server-only';

import { normalizePortraitVariant, type PortraitVariant } from '@/modules/catalog/character/domain';
import {
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  type ShareRev,
} from '@/modules/catalog/sharing/domain';
import { normalizeVersionKey, type VersionKey } from '@/modules/catalog/versioning';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStringStore,
} from '@/platform/redis/server';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;

export type SharePayload = {
  schemaVersion: 1;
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

export function createRedisShareStore(redis: ShareRedisStore): ShareStore {
  return {
    create(id, payload, ttlSeconds) {
      return redis.setIfAbsentWithExpiry(shareKey(id), payload, { seconds: ttlSeconds });
    },
    async get(id) {
      return parseStoredSharePayload(await redis.get<unknown>(shareKey(id)));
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
  if (!value || typeof value !== 'object') return null;
  const payload = value as Partial<SharePayload>;
  if (payload.schemaVersion !== 1) return null;

  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) return null;

  const createdAt = typeof payload.createdAt === 'string' ? payload.createdAt.trim() : '';
  if (!createdAt) return null;

  const parsed: SharePayload = {
    schemaVersion: 1,
    name,
    createdAt,
  };

  if (payload.version !== undefined) {
    const version = normalizeVersionKey(payload.version);
    if (!version) return null;
    parsed.version = version;
  }

  if (payload.rev !== undefined) {
    const rev = normalizeShareRev(payload.rev);
    if (!rev) return null;
    parsed.rev = rev;
  }

  if (payload.portrait !== undefined) {
    const portrait = normalizePortraitVariant(payload.portrait);
    if (portrait) parsed.portrait = portrait;
  }

  if (payload.message !== undefined) {
    const message = normalizeShareMessage(payload.message);
    if (message) parsed.message = message;
  }

  if (payload.fragment !== undefined) {
    const fragment = normalizeShareFragment(payload.fragment);
    if (fragment) parsed.fragment = fragment;
  }

  return parsed;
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
