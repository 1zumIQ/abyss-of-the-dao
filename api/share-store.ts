import { randomBytes } from 'node:crypto';
import { Redis } from '@upstash/redis';
import { normalizeImageVersion, type ImageVersion } from '../src/domain/character';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;
export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;

export type SharePayload = {
  schemaVersion: 1;
  name: string;
  version?: ImageVersion;
  rev?: 2;
  message?: string;
  fragment?: string;
  createdAt: string;
};

export type ShareStore = {
  create(id: string, payload: SharePayload, ttlSeconds: number): Promise<boolean>;
  get(id: string): Promise<SharePayload | null>;
};

let redis: Redis | undefined;

function getRedis(): Redis {
  redis ??= Redis.fromEnv();
  return redis;
}

export const upstashShareStore: ShareStore = {
  async create(id, payload, ttlSeconds) {
    const result = await getRedis().set(shareKey(id), payload, {
      ex: ttlSeconds,
      nx: true,
    });
    return result === 'OK';
  },
  async get(id) {
    const value = await getRedis().get<unknown>(shareKey(id));
    return isSharePayload(value) ? value : null;
  },
};

export function createShareId(): string {
  return randomBytes(9).toString('base64url');
}

export function normalizeShareId(value: string | undefined): string | undefined {
  const id = value?.trim();
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return undefined;
  return id;
}

export function normalizeShareMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim().slice(0, SHARE_MESSAGE_MAX_LENGTH);
  return message || undefined;
}

export function normalizeShareFragment(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const fragment = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, SHARE_FRAGMENT_MAX_LENGTH);
  return fragment || undefined;
}

function shareKey(id: string): string {
  return `share:${id}`;
}

function isSharePayload(value: unknown): value is SharePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<SharePayload>;
  return (
    payload.schemaVersion === 1 &&
    typeof payload.name === 'string' &&
    (payload.version === undefined || normalizeImageVersion(payload.version) !== undefined) &&
    (payload.rev === undefined || payload.rev === 2) &&
    (payload.message === undefined || typeof payload.message === 'string') &&
    (payload.fragment === undefined || typeof payload.fragment === 'string')
  );
}
