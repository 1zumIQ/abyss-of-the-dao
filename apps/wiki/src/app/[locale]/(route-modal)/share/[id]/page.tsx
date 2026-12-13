import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  normalizeShareId,
} from '@daoyuan/sharing/domain';
import {
  resolveCachedShortShareLanding,
} from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { metadataFromShareLanding, ShareLandingBackground } from '../share-page';

type ShareIdPageParams = {
  locale: string;
  id: string;
};

type ShareIdPageProps = {
  params: Promise<ShareIdPageParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const resolveShareIdPage = Effect.fn('wiki.share.resolve-id-page')(function* (params: Promise<ShareIdPageParams>) {
  const { id } = yield* portStep(() => params);
  const normalizedId = normalizeShareId(id);
  return {
    sharePath: normalizedId ? `/share/${encodeURIComponent(normalizedId)}` : '/share',
    result: (yield* portStep(() => resolveCachedShortShareLanding(id))),
  };
});

export function generateMetadata({ params }: ShareIdPageProps) {
  return runPromise(Effect.gen(function* () {
    const { sharePath, result } = yield* resolveShareIdPage(params);
    if (result.kind === 'invalid') notFound();
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return metadataFromShareLanding(result, sharePath, locale);
  }));
}

export default function ShareIdPage({ params }: ShareIdPageProps) {
  return runPromise(Effect.gen(function* () {
    const { result } = yield* resolveShareIdPage(params);
    if (result.kind === 'invalid') notFound();
    return yield* portStep(() => ShareLandingBackground({ result }));
  }));
}
