import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { ConsumerMissingContent } from '@/modules/registry/ui/client/ConsumerMissingContent';
import { messages } from '@/modules/shell/application-messages';

import {
  WorkshopPreviewConsumerDirectoryPage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';
import {
  waitForWorkshopPublicDirectoryRequest,
} from '#workshop/provider/public-directory-request';

import {
  isPublicRegistryNotFound,
  loadPublicPackageDirectory,
} from '../../../_lib/public-registry';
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
 * Renders only the default directory projection. Filters and search live in the
 * client URL state (nuqs), so route changes never re-render the page; the client
 * then walks the Registry cursor chain for one virtualized collection.
 * Cloudflare retains this projection as long-lived ISR; the historical Vercel
 * provider defers only this Registry read to request time because its build
 * environment cannot access the runtime Registry.
 */
export default async function WorkshopDirectoryPage() {
  await waitForWorkshopPublicDirectoryRequest();
  let result;
  try {
    result = await loadPublicPackageDirectory(null, 'all', null, null);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
  return (
    <Suspense fallback={<ConsumerMissingContent checking />}>
      <WorkshopPreviewConsumerDirectoryPage initialProjection={result} />
    </Suspense>
  );
}
