import type { Redis } from '@upstash/redis';
import { normalizePortraitVariant, type PortraitVariant } from '@/modules/catalog/character/domain';
import { normalizeShareFragment, normalizeShareMessage, normalizeShareRev, type ShareRev } from '../domain/share';
import { normalizeVersionKey, type VersionKey } from '@/modules/catalog/versioning';
import { readRedisRestConfig } from './redis/config';

export {
  DEFAULT_SHARE_MESSAGE,
  DEFAULT_SHARE_REV,
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  getShareMessageDisplayText,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
} from '../domain/share';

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

let redis: Redis | undefined;

async function getRedis(): Promise<Redis> {
  if (!redis) {
    const { Redis } = await import('@upstash/redis');
    redis = new Redis(readRedisRestConfig());
  }
  return redis;
}

export const upstashShareStore: ShareStore = {
  async create(id, payload, ttlSeconds) {
    const client = await getRedis();
    const result = await client.set(shareKey(id), payload, {
      ex: ttlSeconds,
      nx: true,
    });
    return result === 'OK';
  },
  async get(id) {
    const client = await getRedis();
    const value = await client.get<unknown>(shareKey(id));
    return parseStoredSharePayload(value);
  },
};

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
    if (portrait) {
      parsed.portrait = portrait;
    }
  }

  if (payload.message !== undefined) {
    const message = normalizeShareMessage(payload.message);
    if (message) {
      parsed.message = message;
    }
  }

  if (payload.fragment !== undefined) {
    const fragment = normalizeShareFragment(payload.fragment);
    if (fragment) {
      parsed.fragment = fragment;
    }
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
