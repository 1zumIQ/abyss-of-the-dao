import { notFound } from 'next/navigation';
import {
  normalizeShareId,
  resolveCachedShortShareLanding,
} from '@/modules/catalog/sharing/server';
import { metadataFromShareLanding, ShareLandingBackground } from '../share-page';

type ShareIdPageParams = {
  id: string;
};

type ShareIdPageProps = {
  params: Promise<ShareIdPageParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function resolveShareIdPage(params: Promise<ShareIdPageParams>) {
  const { id } = await params;
  const normalizedId = normalizeShareId(id);
  return {
    canonicalPath: normalizedId ? `/share/${encodeURIComponent(normalizedId)}` : '/share',
    result: await resolveCachedShortShareLanding(id),
  };
}

export async function generateMetadata({ params }: ShareIdPageProps) {
  const { canonicalPath, result } = await resolveShareIdPage(params);
  if (result.kind === 'invalid') notFound();
  return metadataFromShareLanding(result, canonicalPath);
}

export default async function ShareIdPage({ params }: ShareIdPageProps) {
  const { result } = await resolveShareIdPage(params);
  if (result.kind === 'invalid') notFound();
  return ShareLandingBackground({ result });
}
