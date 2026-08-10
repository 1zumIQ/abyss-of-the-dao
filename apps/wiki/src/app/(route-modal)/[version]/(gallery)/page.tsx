import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning/policy';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning/normalization';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { GalleryLoadingState } from '@/modules/catalog/gallery/ui/GalleryLoadingState';

export const dynamicParams = false;
// Upstash intentionally performs an uncached fetch while Gallery regenerates;
// keep that request from opting the completed document out of lazy ISR.
export const dynamic = 'force-static';
// The previous-week Top N is immutable for the whole week; a weekly cron
// regenerates every version page at the Beijing Monday boundary, and this
// stale-while-revalidate window backstops drift on both deployment lines.
export const revalidate = 604800;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export default async function VersionPage({ params }: { params: Promise<{ version: string }> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <>
      <Suspense fallback={<GalleryLoadingState />}>
        <VersionGallery version={version} />
      </Suspense>
    </>
  );
}
