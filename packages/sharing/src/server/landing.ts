import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { Locale } from '@daoyuan/i18n/core';
import {
  SHARE_OG_IMAGE_PATH,
  SHARE_OG_LOCALE_PARAM,
  normalizeShareId,
  normalizeShareLandingPayload,
  shareQueryPayload,
  type ShareLandingPayload,
} from '@daoyuan/sharing/domain';
import type { ShareReader } from './share-repository';
import { storedShare } from './stored-share';

/** What a landing page needs of a share; the page owns its own copy, in its own language. */
export type ShareLandingResult =
  | Readonly<{ kind: 'ready'; shareLanding: ShareLandingPayload; description: string; ogImagePath: string }>
  | Readonly<{ kind: 'expired'; ogImagePath: string }>
  | Readonly<{ kind: 'invalid' }>;

/** What share landings read: the stored shares and the shared characters. */
export type ShareLandingSources = Readonly<{
  store: ShareReader;
  catalog: Readonly<{
    findDatasetCharacterByName(version: VersionKey, name: string): Promise<CharacterRecord | null>;
    getCharacterTermSummary(version: VersionKey, character: CharacterRecord): Promise<string>;
  }>;
}>;

function ogImagePathOf(params: Readonly<Record<string, string>>): string {
  return `${SHARE_OG_IMAGE_PATH}?${new URLSearchParams(params).toString()}`;
}

/** The image of a character, or of the share a direct link carries. */
export function directShareOgImagePath(
  { name, version, rev, portrait, message, fragment }: Pick<ShareLandingPayload, 'name' | 'version'> & Partial<ShareLandingPayload>,
): string {
  return ogImagePathOf({
    name,
    version,
    ...(rev ? { rev: String(rev) } : {}),
    ...(portrait ? { portrait } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  });
}

/**
 * A landing's OG image in the language its page renders in. The explicit
 * language makes each language of a share its own image URL and CDN entry,
 * and overrides the sharer's stored language.
 */
export function shareOgImagePathForLocale(ogImagePath: string, locale: Locale): string {
  const [pathname = '', query = ''] = ogImagePath.split('?', 2);
  const params = new URLSearchParams(query);
  params.set(SHARE_OG_LOCALE_PARAM, locale);
  return `${pathname}?${params.toString()}`;
}

/** Resolves short and direct share links into their landing page. */
export function createShareLandingResolver({ store, catalog }: ShareLandingSources) {
  const readyLanding = (
    character: CharacterRecord,
    shareLanding: ShareLandingPayload,
    ogImagePath: string,
  ): Effect.Effect<ShareLandingResult, unknown> => (
    portStep(() => catalog.getCharacterTermSummary(shareLanding.version, character)).pipe(
      Effect.map((description) => ({ kind: 'ready', shareLanding, description, ogImagePath })),
    )
  );

  function resolveShortShareLanding(shareIdValue: unknown): Promise<ShareLandingResult> {
    return runPromise(Effect.gen(function* (): Effect.fn.Return<ShareLandingResult, unknown> {
      const shareId = normalizeShareId(shareIdValue);
      if (!shareId) return { kind: 'invalid' };

      const storedPayload = yield* portStep(() => store.get(shareId));
      if (!storedPayload) return { kind: 'expired', ogImagePath: ogImagePathOf({ expired: '1' }) };

      const stored = yield* storedShare(storedPayload, catalog.findDatasetCharacterByName);
      if (!stored) return { kind: 'invalid' };
      return yield* readyLanding(stored.character, stored.payload, ogImagePathOf({ share: shareId }));
    }));
  }

  function resolveDirectShareLanding(searchParams: URLSearchParams): Promise<ShareLandingResult> {
    return runPromise(Effect.gen(function* (): Effect.fn.Return<ShareLandingResult, unknown> {
      const payload = normalizeShareLandingPayload(shareQueryPayload(searchParams));
      if (!payload) return { kind: 'invalid' };

      const character = yield* portStep(() => catalog.findDatasetCharacterByName(payload.version, payload.name));
      if (!character) return { kind: 'invalid' };
      const shareLanding = { ...payload, name: character.name };
      return yield* readyLanding(character, shareLanding, directShareOgImagePath(shareLanding));
    }));
  }

  return Object.freeze({ resolveShortShareLanding, resolveDirectShareLanding });
}
