import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  resolveCachedDirectShareLanding,
  searchParamsRecordToURLSearchParams,
} from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { metadataFromShareLanding, ShareLandingBackground } from './share-page';

type SharePageSearchParams = Record<string, string | string[] | undefined>;

type SharePageProps = {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<SharePageSearchParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const resolveSharePage = Effect.fn('wiki.share.resolve-page')(function* (searchParams: Promise<SharePageSearchParams> | undefined) {
  const resolvedSearchParams = searchParams ? (yield* portStep(() => searchParams)) : {};
  const query = searchParamsRecordToURLSearchParams(resolvedSearchParams).toString();
  return {
    sharePath: query ? `/share?${query}` : '/share',
    result: (yield* portStep(() => resolveCachedDirectShareLanding(query))),
  };
});

export function generateMetadata({ params, searchParams }: SharePageProps) {
  return runPromise(Effect.gen(function* () {
    const { sharePath, result } = yield* resolveSharePage(searchParams);
    if (result.kind === 'invalid') notFound();
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return metadataFromShareLanding(result, sharePath, locale);
  }));
}

export default function SharePage({ searchParams }: SharePageProps) {
  return runPromise(Effect.gen(function* () {
    const { result } = yield* resolveSharePage(searchParams);
    if (result.kind === 'invalid') notFound();
    return yield* portStep(() => ShareLandingBackground({ result }));
  }));
}
