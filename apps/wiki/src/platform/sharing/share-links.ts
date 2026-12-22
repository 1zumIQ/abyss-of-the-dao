import 'server-only';

import { normalizeVersionKey } from '@daoyuan/content/versioning';
import type { Locale } from '@daoyuan/i18n/core';
import { requestLocale } from '@daoyuan/i18n/routing';
import type {
  CreateSharePayload,
  CreateShareResult,
} from '@daoyuan/sharing/domain';
import {
  getRequestHeadersOrigin,
  type HttpHeaderReader,
} from '@/platform/http/server';
import { createShareLink, type ShareSubjectResolver } from '@daoyuan/sharing/server';
import { defaultShareStore } from './share-store';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Wiki shares catalog characters of a published Wiki version. */
export const resolveWikiShareSubject: ShareSubjectResolver = ({ name, version }) => runPromise(Effect.gen(function* () {
  const catalogVersion = normalizeVersionKey(version);
  if (!catalogVersion) return yield* Effect.die(new Error('Invalid version'));
  const character = yield* portStep(() => wikiCatalog.findDatasetCharacterByName(catalogVersion, name));
  return character ? { name: character.name, version: catalogVersion } : null;
}));

/**
 * The language the sharer's page rendered in, by the locale middleware's own
 * rule: the page address's prefix, then the saved preference, then
 * `Accept-Language`, then English. A server action posts from the page, whose
 * same-origin referrer policy sends its address as `Referer`; without one the
 * request's own preference headers decide.
 */
export function sharerLocale(headers: HttpHeaderReader): Locale {
  const preferences = new Headers();
  for (const name of ['cookie', 'accept-language']) {
    const value = headers.get(name);
    if (value !== null) preferences.set(name, value);
  }
  return requestLocale({ url: pageUrl(headers.get('referer')), headers: preferences });
}

/** Only the page path matters; a missing or malformed referrer names no locale. */
function pageUrl(referer: string | null): string {
  const unprefixed = 'http://localhost/';
  if (!referer) return unprefixed;
  try {
    return new URL(referer).href;
  } catch {
    return unprefixed;
  }
}

export function createShareLinkForRequest(
  payload: CreateSharePayload,
  headers: HttpHeaderReader,
): Promise<CreateShareResult> {
  return runPromise(portStep(() => createShareLink(payload, {
      origin: getRequestHeadersOrigin(headers, {
        fallbackUrl: 'https://localhost:3000',
      }),
      locale: sharerLocale(headers),
      store: defaultShareStore,
      resolveSubject: resolveWikiShareSubject,
    })));
}
