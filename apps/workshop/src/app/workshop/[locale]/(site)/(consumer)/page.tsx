import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { Suspense } from 'react';

import { ConsumerDirectoryPageFallback } from '@/modules/registry/ui/client/ConsumerDirectoryPage';
import { messages } from '@/modules/shell/application-messages';

import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import { WorkshopDirectoryProjection } from '../../../_components/WorkshopDirectoryProjection';
import { createWorkshopPageMetadata } from '../../../_lib/workshop-metadata';

export const revalidate = 31_536_000;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
    },
    '/workshop',
    {
      title: translate(messages, locale, 'metadata.publicDirectory'),
      description: translate(messages, locale, 'metadata.publicDirectoryDescription'),
    },
  );
}

/**
 * The page shell returns at once: the directory chrome is the Suspense fallback, and the default projection's
 * Registry read streams inside the boundary. Cloudflare retains the rendered projection as long-lived ISR; the
 * historical Vercel provider defers only this Registry read to request time because its build environment cannot
 * access the runtime Registry.
 */
export default function WorkshopDirectoryPage() {
  return (
    <Suspense fallback={<ConsumerDirectoryPageFallback />}>
      <WorkshopDirectoryProjection />
    </Suspense>
  );
}
