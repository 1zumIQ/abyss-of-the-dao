import { randomBytes } from 'node:crypto';
import { Redis } from '@upstash/redis';
import { normalizeImageVersion, type ImageVersion } from '../shared/character';
import { normalizeShareRev, type ShareRev } from '../shared/share';
export {
  DEFAULT_SHARE_REV,
  DEFAULT_SHARE_MESSAGE,
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  getShareMessageDisplayText,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
} from '../shared/share';

export const SHARE_TTL_SECONDS = 60 * 60 * 24 * 30;

export type SharePayload = {
  schemaVersion: 1;
  name: string;
  version?: ImageVersion;
  rev?: ShareRev;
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
    (payload.rev === undefined || normalizeShareRev(payload.rev) !== undefined) &&
    (payload.message === undefined || typeof payload.message === 'string') &&
    (payload.fragment === undefined || typeof payload.fragment === 'string')
  );
}
