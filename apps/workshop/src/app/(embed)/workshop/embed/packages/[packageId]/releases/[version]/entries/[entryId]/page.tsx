import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@/modules/registry/domain/preview-route';
import { WorkshopConsumerPreview } from '@/modules/registry/ui/client/WorkshopConsumerPreview';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;
export const metadata: Metadata = {
  title: "Workshop entry preview",
  robots: { index: false, follow: false, nocache: true },
};

export default async function WorkshopModalEntryEmbedPage({ params }: Readonly<{
  params: Promise<WorkshopModalEntryRouteParams>;
}>) {
  const entry = decodeWorkshopPreviewRouteParams(await params);
  if (!entry) notFound();
  return <WorkshopConsumerPreview entry={entry} publicPreview={readWorkshopRuntimeEnvironment() === 'production'} />;
}
