import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { ConsumerMissingContent } from '@/modules/registry/ui/client/ConsumerMissingContent';

import { consumerPublisherPageCodec } from '@/modules/registry/domain/public-index-query';
import { workshopPublisherPagePath } from '@/modules/registry/domain/routes';
import {
  WorkshopPreviewConsumerPublisherPage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPublisherPage';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import {
  isPublicRegistryNotFound,
  loadPublicPublisher,
} from '../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../_lib/workshop-metadata';

interface PublisherPageProps {
  params: Promise<{ publisherId: string }>;
}

export const revalidate = 31_536_000;

async function publisherPageData(publisherId: string) {
  try {
    return await loadPublicPublisher(publisherId, null);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: PublisherPageProps): Promise<Metadata> {
  const { publisherId } = await params;
  const projection = await publisherPageData(publisherId);
  const { publisher } = consumerPublisherPageCodec.decode(projection).data;
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
    },
    workshopPublisherPagePath(publisher.publisherId),
    {
      title: publisher.currentDisplayName,
      description: `View community MODs publicly released by ${publisher.currentDisplayName} on DaoYuan Workshop.`,
    },
  );
}

/**
 * Renders only the first publisher package page; the client walks the Registry
 * cursor chain from it, so the route stays ISR-cacheable.
 */
export default async function PublisherPage({ params }: PublisherPageProps) {
  const { publisherId } = await params;
  const projection = await publisherPageData(publisherId);
  return (
    <Suspense fallback={<ConsumerMissingContent checking />}>
      <WorkshopPreviewConsumerPublisherPage
        initialProjection={projection}
        publisherId={publisherId}
      />
    </Suspense>
  );
}
