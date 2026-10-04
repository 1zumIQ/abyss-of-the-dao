import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@/modules/registry/domain/preview-route';
import { WorkshopConsumerPreview } from '@/modules/registry/ui/client/WorkshopConsumerPreview';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Workshop 词条预览',
  robots: { index: false, follow: false, nocache: true },
};

export default async function WorkshopModalEntryEmbedPage({ params }: Readonly<{
  params: Promise<WorkshopModalEntryRouteParams>;
}>) {
  const entry = decodeWorkshopPreviewRouteParams(await params);
  if (!entry) notFound();
  return <WorkshopConsumerPreview entry={entry} />;
}
