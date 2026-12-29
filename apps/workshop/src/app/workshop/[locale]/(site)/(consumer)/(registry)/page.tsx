import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';

import { ConsumerDirectoryPageFallback } from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';
import { messages } from '@/app/workshop/_lib/application-messages';

import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { WorkshopDirectoryProjection } from '@/app/workshop/_components/WorkshopDirectoryProjection';
import { createWorkshopPageMetadata } from '@/app/workshop/_lib/workshop-metadata';

// The document renders the default query, so the list's URL state cannot bail
// it out to client rendering.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return createWorkshopPageMetadata(
      process.env.PUBLIC_SITE_ORIGIN,
      '/workshop',
      locale,
      {
        title: translate(messages, locale, 'metadata.publicDirectory'),
        description: translate(messages, locale, 'metadata.publicDirectoryDescription'),
      },
    );
  }));
}

/**
 * The document carries the default projection's first page in Registry order; Cloudflare retains it as long-lived
 * ISR. A client navigation shows the directory chrome while that render arrives.
 */
export default function WorkshopDirectoryPage() {
  return (
    <NavigationSuspense fallback={<ConsumerDirectoryPageFallback />}>
      <WorkshopDirectoryProjection />
    </NavigationSuspense>
  );
}
