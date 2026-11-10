import { notFound } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning/policy';
import { normalizeVersionKey } from '@daoyuan/content/versioning/normalization';
import { VersionGallery } from '@/app/composition/VersionGallery';

export const dynamicParams = false;
// Upstash intentionally performs an uncached fetch while Gallery regenerates;
// keep that request from opting the completed document out of lazy ISR.
export const dynamic = 'force-static';
// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md. The weekly cron
// still regenerates every version page at the Beijing Monday boundary for the
// previous-week Top N.
export const revalidate = 300;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export default async function VersionPage({ params }: { params: Promise<{ version: string }> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  // Version data suspends into the segment's own loading.tsx boundary; a second
  // boundary here would only re-emit the same skeleton.
  return <VersionGallery version={version} />;
}
