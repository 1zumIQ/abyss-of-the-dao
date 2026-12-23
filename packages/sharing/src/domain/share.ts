import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/content/character/domain';
import { codeUnitCut } from '@daoyuan/schema/text';

export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;
export type ShareRev = 1 | 2;
export const SHARE_MODAL_PENDING_TARGET_STORAGE_KEY = 'daoyuan_share_modal_pending_target';
/**
 * The share OG image query parameter naming the image language. A landing
 * always sets it, so each language of one share is its own CDN entry.
 */
export const SHARE_OG_LOCALE_PARAM = 'lang';
/** The route that renders share images, which the App rate-limits and lets crawlers read. */
export const SHARE_OG_IMAGE_PATH = '/api/og';
export const SHARE_OG_IMAGE_SIZE = Object.freeze({ width: 1200, height: 630 });
/** What a share without a message says, in its image and in the page's comment. */
export const DEFAULT_SHARE_MESSAGE = Object.freeze({
  en: 'This person has nothing to say, meow~',
  zh: '这个人什么都没有说喵~',
});

export function normalizeShareId(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value.trim() : undefined;
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return undefined;
  return id;
}

export function normalizeShareMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  const message = trimmed.slice(0, codeUnitCut(trimmed, SHARE_MESSAGE_MAX_LENGTH)).trim();
  return message || undefined;
}

export function normalizeShareRev(value: unknown): ShareRev | undefined {
  if (value === 1 || value === '1') return 1;
  if (value === 2 || value === '2') return 2;
  return undefined;
}

export function normalizeShareFragment(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const fragment = normalized.slice(0, codeUnitCut(normalized, SHARE_FRAGMENT_MAX_LENGTH)).trim();
  return fragment || undefined;
}

export type ShareLandingPayload = {
  name: string;
  version: VersionKey;
  /** 2 for a share of a fragment, 1 for a character. */
  rev: ShareRev;
  portrait?: PortraitVariant;
  message?: string;
  fragment?: string;
};

export type CreateSharePayload = Omit<ShareLandingPayload, 'version' | 'rev'> & { version: string };

export type CreateShareResult = { url: string };

export type CreateShare = (payload: CreateSharePayload) => Promise<CreateShareResult>;

/** The payload a direct share link carries in its query, unread; a repeated parameter counts once, first. */
export function shareQueryPayload(query: URLSearchParams): Readonly<Record<keyof ShareLandingPayload, string | null>> {
  return {
    name: query.get('name'),
    version: query.get('version'),
    rev: query.get('rev'),
    portrait: query.get('portrait'),
    message: query.get('message'),
    fragment: query.get('fragment'),
  };
}

export function normalizeShareLandingPayload(value: unknown): ShareLandingPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, unknown>;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) return null;

  const version = normalizeVersionKey(payload.version);
  if (!version) return null;
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? 1);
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
