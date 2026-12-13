import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { Suspense } from 'react';

import { ConsumerDirectoryPageFallback } from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';
import { messages } from '@/app/workshop/_lib/application-messages';

import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { WorkshopDirectoryProjection } from '../../../_components/WorkshopDirectoryProjection';
import { createWorkshopPageMetadata } from '../../../_lib/workshop-metadata';

export const revalidate = 31_536_000;

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return createWorkshopPageMetadata(
      {
        publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
        runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
      },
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
 * The page shell returns at once: the directory chrome is the Suspense fallback, and the default projection's
 * Registry read streams inside the boundary. Cloudflare retains the rendered projection as long-lived ISR.
 */
export default function WorkshopDirectoryPage() {
  return (
    <Suspense fallback={<ConsumerDirectoryPageFallback />}>
      <WorkshopDirectoryProjection />
    </Suspense>
  );
}
