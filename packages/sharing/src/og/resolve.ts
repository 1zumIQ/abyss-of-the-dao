import 'server-only';

import * as Effect from 'effect/Effect';

import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { portStep } from '@daoyuan/effect-kit/ports';
import { DEFAULT_LOCALE, parseLocale, type Locale } from '@daoyuan/i18n/core';
import {
  normalizeShareId,
  normalizeShareLandingPayload,
  parseOgImagePath,
  SHARE_OG_LOCALE_PARAM,
  shareQueryPayload,
  type ShareLandingPayload,
  type WikiEntryShare,
  type WorkshopShare,
} from '@daoyuan/sharing/domain';
import type { ShareReader } from '@daoyuan/sharing/server';

import { characterCard, type OgCard } from './card';

/** What a direct image request lacks, never what it asked for, and how its 400 says so. */
export const OG_REJECTIONS = Object.freeze({
  missing_version: 'Version is required',
  invalid_version: 'Invalid version',
  missing_name: 'Name is required',
});
export type OgRejection = keyof typeof OG_REJECTIONS;

/** What an image request asks for once its subject is read. */
export type OgResolution =
  | Readonly<{ kind: 'card'; card: OgCard; locale: Locale }>
  | Readonly<{ kind: 'rejected'; reason: OgRejection }>
  /** No such image, or a subject its owner does not show. */
  | Readonly<{ kind: 'missing' }>;

/**
 * The one read each subject makes of its owner, in the language of its card;
 * null for a subject the owner does not show. A failed read fails the image.
 */
export type OgSubjectSources = Readonly<{
  readShare: ShareReader['get'];
  findCharacter(version: VersionKey, name: string): Promise<CharacterRecord | null>;
  /** The card of a subject only the image Worker draws; without it that image is missing. */
  readCard?(subject: WikiEntryShare | WorkshopShare, locale: Locale): Effect.Effect<OgCard | null, unknown>;
}>;

/** A direct image's payload, null for a blank name, or what its request lacks. */
function directPayload(query: URLSearchParams): ShareLandingPayload | OgRejection | null {
  const version = query.get('version');
  if (!version) return 'missing_version';
  if (!normalizeVersionKey(version)) return 'invalid_version';
  if (!query.get('name')) return 'missing_name';
  return normalizeShareLandingPayload(shareQueryPayload(query));
}

/**
 * Reads what an image URL names. The language is the URL's, then the one the
 * sharer stored, then English; never the crawler's request headers, so one
 * URL always answers the same image.
 */
export function createOgResolver({ readShare, findCharacter, readCard }: OgSubjectSources) {
  const storedShare = Effect.fn('sharing.og.read-share')((id: string) => portStep(() => readShare(id)));
  const characterOf = Effect.fn('sharing.og.read-character')(function* (landing: ShareLandingPayload) {
    const character = yield* portStep(() => findCharacter(landing.version, landing.name));
    return character && characterCard(character, landing);
  });

  return Effect.fn('sharing.og.resolve')(function* (url: URL): Effect.fn.Return<OgResolution, unknown> {
    const subject = parseOgImagePath(url.pathname);
    if (subject === null) return { kind: 'missing' };
    const query = url.searchParams;
    const urlLocale = parseLocale(query.get(SHARE_OG_LOCALE_PARAM));
    const answer = (card: OgCard | null, locale: Locale): OgResolution => (
      card ? { kind: 'card', card, locale } : { kind: 'missing' }
    );

    if (subject !== 'query') {
      const locale = urlLocale ?? DEFAULT_LOCALE;
      if (subject.kind === 'site') return answer(subject, locale);
      return answer(readCard ? yield* readCard(subject, locale) : null, locale);
    }

    const shareId = normalizeShareId(query.get('share'));
    const share = shareId ? yield* storedShare(shareId) : null;
    const locale = urlLocale ?? share?.locale ?? DEFAULT_LOCALE;
    if (query.get('expired') === '1' || (shareId && !share)) return answer({ kind: 'expired' }, locale);
    if (share) {
      if (share.kind === 'character') return answer(yield* characterOf(share), locale);
      return answer(readCard ? yield* readCard(share, locale) : null, locale);
    }

    const direct = directPayload(query);
    if (typeof direct === 'string') return { kind: 'rejected', reason: direct };
    return answer(direct && (yield* characterOf(direct)), locale);
  });
}
