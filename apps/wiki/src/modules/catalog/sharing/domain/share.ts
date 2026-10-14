import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/catalog/character/domain';

export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;
export const DEFAULT_SHARE_MESSAGE = "This person has nothing to say, meow~";
export const LEGACY_SHARE_VERSION_KEY: VersionKey = 'v51';
export const SHARE_REVISIONS = [1, 2] as const;
export type ShareRev = (typeof SHARE_REVISIONS)[number];
export const DEFAULT_SHARE_REV: ShareRev = 1;
export const SHARE_MODAL_PENDING_TARGET_STORAGE_KEY = 'daoyuan_share_modal_pending_target';

export function normalizeDirectShareText(value: string | null | undefined): string | undefined {
  return value ?? undefined;
}

export function normalizeShareId(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value.trim() : undefined;
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return undefined;
  return id;
}

export function normalizeShareMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim().slice(0, SHARE_MESSAGE_MAX_LENGTH);
  return message || undefined;
}

export function normalizeShareRev(value: unknown): ShareRev | undefined {
  if (value === 1 || value === '1') return 1;
  if (value === 2 || value === '2') return 2;
  return undefined;
}

export function getShareMessageDisplayText(value: unknown): string {
  return normalizeShareMessage(value) ?? DEFAULT_SHARE_MESSAGE;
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

export type ShareLandingPayload = {
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  portrait?: PortraitVariant;
  message?: string;
  fragment?: string;
};

export type CreateSharePayload = {
  name: string;
  version: string;
  rev?: number;
  portrait?: PortraitVariant;
  message?: string;
  fragment?: string;
};

export type CreateShareResult = {
  id: string;
  url: string;
  expiresInSeconds: number;
};

export type CreateShare = (payload: CreateSharePayload) => Promise<CreateShareResult>;

export function normalizeShareLandingPayload(value: unknown): ShareLandingPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, unknown>;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) return null;

  const version = normalizeVersionKey(payload.version);
  if (!version) return null;
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);
  const portrait = normalizePortraitVariant(payload.portrait);

  return {
    name,
    ...(version ? { version } : {}),
    ...(rev ? { rev } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  };
}
