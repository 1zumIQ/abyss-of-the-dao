import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/content/character/domain';
import {
  WORKSHOP_PACKAGE_ID_PATTERN,
  WORKSHOP_WIKI_ENTRY_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import { codeUnitCut } from '@daoyuan/schema/text';

import { WORKSHOP_RELEASE_VERSION_PATTERN, type WikiEntrySubject, type WorkshopPackageSubject } from './subject';

export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;
export type ShareRev = 1 | 2;
export const SHARE_MODAL_PENDING_TARGET_STORAGE_KEY = 'daoyuan_share_modal_pending_target';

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

/** A share of a builtin character, or of a passage of its text. */
export type CharacterShare = Readonly<{ kind: 'character' }> & ShareLandingPayload;
/** A share of a Workshop entry in the Wiki, or of a passage of its text. */
export type WikiEntryShare = WikiEntrySubject & Readonly<{ message?: string; fragment?: string }>;
/** A share whose subject the Wiki shows. */
export type WikiShare = CharacterShare | WikiEntryShare;
/** A share of a Workshop package or release, which has no text to quote. */
export type WorkshopShare = WorkshopPackageSubject & Readonly<{ message?: string }>;
/** One subject and the context its sharer added, limited to what that subject supports. */
export type Share = WikiShare | WorkshopShare;

/** What a page offers to share: its subject, with the portrait or passage it has selected. */
export type ShareTarget =
  | (Readonly<{ kind: 'character'; version: string }> & Pick<ShareLandingPayload, 'name' | 'portrait' | 'fragment'>)
  | (WikiEntrySubject & Readonly<{ fragment?: string }>)
  | WorkshopPackageSubject;
/** A share as its author's page asks for it; the app that owns the subject confirms the rest. */
export type ShareRequest = ShareTarget & Readonly<{ message?: string }>;

/**
 * Whether a deployment writes shares of Workshop subjects. Production only
 * reads them until every deployed reader, a rollback build included, decodes
 * v3; its Workshop links stay canonical. Removing this gate activates them.
 */
export function writesWorkshopShares(environment: string | undefined): boolean {
  return environment !== 'production';
}

export type CreateShareResult = { url: string };

export type CreateShare = (request: ShareRequest) => Promise<CreateShareResult>;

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

/** Reads a share request; null for an unknown subject, or for context that its subject does not support. */
export function normalizeShareRequest(value: unknown): Share | null {
  if (!value || typeof value !== 'object') return null;
  const request = value as Record<string, unknown>;
  if (request.kind === 'character') {
    const landing = normalizeShareLandingPayload(request);
    return landing && { kind: 'character', ...landing };
  }

  const message = normalizeShareMessage(request.message);
  const fragment = normalizeShareFragment(request.fragment);
  const context = { ...(message ? { message } : {}) };
  if (request.portrait !== undefined) return null;
  if (request.kind === 'wiki-entry') {
    const { entryKind, entryId } = request;
    if (entryKind !== 'character' && entryKind !== 'lore') return null;
    if (typeof entryId !== 'string' || !WORKSHOP_WIKI_ENTRY_ID_PATTERN.test(entryId)) return null;
    return { kind: 'wiki-entry', entryKind, entryId, ...context, ...(fragment ? { fragment } : {}) };
  }

  const { packageId, version } = request;
  if (fragment || typeof packageId !== 'string' || !WORKSHOP_PACKAGE_ID_PATTERN.test(packageId)) return null;
  if (request.kind === 'package') return { kind: 'package', packageId, ...context };
  if (request.kind !== 'release' || typeof version !== 'string' || !WORKSHOP_RELEASE_VERSION_PATTERN.test(version)) return null;
  return { kind: 'release', packageId, version, ...context };
}
