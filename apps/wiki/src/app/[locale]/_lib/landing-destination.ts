import 'server-only';

import { versionPath } from '@daoyuan/content/versioning';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { Locale } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import * as Effect from 'effect/Effect';
import type { NextRequest } from 'next/server';

import { DEFAULT_VERSION_COOKIE_NAME } from '@/features/preferences/preferences';
import { wikiPublishedVersions } from '@/platform/catalog';

/** The version page the landing address opens for one visitor, with the query it arrived with. */
export const landingDestination = Effect.fn('wiki.landing.destination')(function* (
  visit: Readonly<{ locale: Locale; cookies: Pick<NextRequest['cookies'], 'get'>; query: URLSearchParams }>,
): Effect.fn.Return<string, unknown> {
  const preferredVersion = visit.cookies.get(DEFAULT_VERSION_COOKIE_NAME)?.value;
  const version = yield* portStep(() => wikiPublishedVersions.landing(preferredVersion));

  // A Chinese landing opens the Chinese address, so `/zh` stays Chinese for crawlers.
  const pathname = localizedPathname(versionPath(version), visit.locale);
  const query = new URLSearchParams(visit.query);
  if (!preferredVersion) query.set('fromHome', 'true');
  return query.size > 0 ? `${pathname}?${query}` : pathname;
});
