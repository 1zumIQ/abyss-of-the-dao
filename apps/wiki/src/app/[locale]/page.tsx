import type { Route } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { parseLocale, DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { landingDestination } from './_lib/landing-destination';

type RootSearchParams = Record<string, string | string[] | undefined>;

type PageProps = {
  params?: Promise<{ locale: string }>;
  searchParams?: Promise<RootSearchParams>;
};

/**
 * The landing redirect depends on each visitor's saved version, so it is never
 * stored. As a force-dynamic page it bypasses the shared Response Store before
 * lookup; the version pages it opens keep their shared cache. Proxy answers a
 * document request with the same redirect before any render, so this page
 * serves in-app navigation, whose redirect the client router follows.
 */
export const dynamic = 'force-dynamic';

function toQuery(searchParams: RootSearchParams | undefined): URLSearchParams {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (typeof value === 'undefined') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.append(key, value);
    }
  }

  return params;
}

export default function Page({ params, searchParams }: PageProps = {}) {
  return runPromise(Effect.gen(function* () {
    const resolvedSearchParams = searchParams ? (yield* portStep(() => searchParams)) : undefined;
    const locale = parseLocale(params ? (yield* portStep(() => params)).locale : undefined) ?? DEFAULT_LOCALE;

    const cookieStore = yield* portStep(() => cookies());
    redirect((yield* landingDestination({ locale, cookies: cookieStore, query: toQuery(resolvedSearchParams) })) as Route);
  }));
}
