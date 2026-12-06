import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/content/character/domain';

export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;
export const LEGACY_SHARE_VERSION_KEY: VersionKey = 'v51';
export type ShareRev = 1 | 2;
export const DEFAULT_SHARE_REV: ShareRev = 1;
export const SHARE_MODAL_PENDING_TARGET_STORAGE_KEY = 'daoyuan_share_modal_pending_target';
/**
 * The share OG image query parameter naming the image language. A landing
 * always sets it, so each language of one share is its own CDN entry.
 */
export const SHARE_OG_LOCALE_PARAM = 'lang';

export function normalizeShareId(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value.trim() : undefined;
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return undefined;
  return id;
}

function sliceCodeUnitSafe(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  const last = value.charCodeAt(maxLength - 1);
  const next = value.charCodeAt(maxLength);
  if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
    return value.slice(0, maxLength - 1);
  }
  return value.slice(0, maxLength);
}

export function normalizeShareMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = sliceCodeUnitSafe(value.trim(), SHARE_MESSAGE_MAX_LENGTH).trim();
  return message || undefined;
}

export function normalizeShareRev(value: unknown): ShareRev | undefined {
  if (value === 1 || value === '1') return 1;
  if (value === 2 || value === '2') return 2;
  return undefined;
}

export function normalizeShareFragment(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const fragment = sliceCodeUnitSafe(
    value
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    SHARE_FRAGMENT_MAX_LENGTH,
  ).trim();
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

export function normalizeShareLandingPayload(value: unknown): (
  ShareLandingPayload & { version: VersionKey; rev: ShareRev }
) | null {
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
    version,
    rev,
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  };
}
