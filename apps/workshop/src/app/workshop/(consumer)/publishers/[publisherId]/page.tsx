import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { workshopPublisherPagePath } from '@/modules/registry/domain';
import { PublisherProfile } from '@/modules/registry/ui';

import {
  isPublicRegistryNotFound,
  loadPublicPublisher,
} from '../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../_lib/workshop-metadata';

interface PublisherPageProps {
  params: Promise<{ publisherId: string }>;
  searchParams: Promise<{ cursor?: string | string[] }>;
}

async function publisherPageData(publisherId: string, cursor: string | null) {
  try {
    return await loadPublicPublisher(publisherId, cursor);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
  searchParams,
}: PublisherPageProps): Promise<Metadata> {
  const { publisherId } = await params;
  const rawCursor = (await searchParams).cursor;
  const cursor = typeof rawCursor === 'string' ? rawCursor : null;
  const { publisher } = await publisherPageData(publisherId, cursor);
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      vercelEnvironment: process.env.VERCEL_ENV,
    },
    workshopPublisherPagePath(publisher.publisherId),
    {
      title: publisher.currentDisplayName,
      description: `查看 ${publisher.currentDisplayName} 在道渊创意工坊公开发布的社区 MOD。`,
    },
  );
}

export default async function PublisherPage({
  params,
  searchParams,
}: PublisherPageProps) {
  const { publisherId } = await params;
  const rawCursor = (await searchParams).cursor;
  const cursor = typeof rawCursor === 'string' ? rawCursor : null;
  const data = await publisherPageData(publisherId, cursor);
  return (
    <PublisherProfile
      publisher={data.publisher}
      packages={data.packages.items}
      nextCursor={data.packages.nextCursor}
    />
  );
}
