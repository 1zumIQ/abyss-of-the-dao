import type { Route } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { versionPath } from '@daoyuan/content/versioning';
import { parseLocale, DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { localizedPathname } from '@daoyuan/i18n/routing';
import { wikiPublishedVersions } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type RootSearchParams = Record<string, string | string[] | undefined>;

type PageProps = {
  params?: Promise<{ locale: string }>;
  searchParams?: Promise<RootSearchParams>;
};

/**
 * The landing redirect depends on each visitor's saved version, so it is never
 * stored. As a force-dynamic page it bypasses the shared Response Store before
 * lookup; the version pages it opens keep their shared cache.
 */
export const dynamic = 'force-dynamic';

function serializeSearchParams(searchParams: RootSearchParams | undefined): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'undefined') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.append(key, value);
    }
  }

  return params.toString();
}

export default function Page({ params, searchParams }: PageProps = {}) {
  return runPromise(Effect.gen(function* () {
    const resolvedSearchParams = searchParams ? (yield* portStep(() => searchParams)) : undefined;
    const locale = parseLocale(params ? (yield* portStep(() => params)).locale : undefined) ?? DEFAULT_LOCALE;

    const cookieStore = yield* portStep(() => cookies());
    const preferredVersion = cookieStore.get('default-version')?.value;
    const version = yield* portStep(() => wikiPublishedVersions.landing(preferredVersion));

    // A Chinese landing opens the Chinese address, so `/zh` stays Chinese for crawlers.
    const targetPath = localizedPathname(versionPath(version), locale);
    const queryMap = { ...resolvedSearchParams };
    if (!preferredVersion) {
      queryMap.fromHome = 'true';
    }
    const query = serializeSearchParams(queryMap);

    redirect((query ? `${targetPath}?${query}` : targetPath) as Route);
  }));
}
