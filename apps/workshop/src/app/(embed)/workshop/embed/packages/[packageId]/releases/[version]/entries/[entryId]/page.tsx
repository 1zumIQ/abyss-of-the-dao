import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  EmbedModalBridge,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import {
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import {
  loadWorkshopModalEntry,
} from '@/modules/registry/server/modal-entry';
import {
  WorkshopModalContent,
} from '@/modules/registry/ui/client/WorkshopModalContent';

type WorkshopModalEntryEmbedPageProps = Readonly<{
  params: Promise<{
    packageId: string;
    version: string;
    entryId: string;
  }>;
}>;

export const metadata: Metadata = {
  title: 'Workshop 词条预览',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function WorkshopModalEntryEmbedPage({
  params,
}: WorkshopModalEntryEmbedPageProps) {
  const projection = await loadWorkshopModalEntry(await params);
  if (!projection) notFound();

  const canonicalPath = workshopModalEntryEmbedPath(
    projection.packageId,
    projection.version,
    projection.entryId,
  );
  const detailHref = workshopExactReleasePagePath(
    projection.packageId,
    projection.version,
  );

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <WorkshopModalContent
        asset={projection.asset}
        detailHref={detailHref}
      />
    </EmbedModalBridge>
  );
}
