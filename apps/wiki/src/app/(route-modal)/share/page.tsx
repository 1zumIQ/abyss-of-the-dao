import { notFound } from 'next/navigation';
import {
  resolveCachedDirectShareLanding,
  searchParamsRecordToURLSearchParams,
} from '@/modules/catalog/sharing/server';
import { metadataFromShareLanding, ShareLandingBackground } from './share-page';

type SharePageSearchParams = Record<string, string | string[] | undefined>;

type SharePageProps = {
  searchParams?: Promise<SharePageSearchParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function resolveSharePage(searchParams: Promise<SharePageSearchParams> | undefined) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const query = searchParamsRecordToURLSearchParams(resolvedSearchParams).toString();
  return {
    canonicalPath: query ? `/share?${query}` : '/share',
    result: await resolveCachedDirectShareLanding(query),
  };
}

export async function generateMetadata({ searchParams }: SharePageProps) {
  const { canonicalPath, result } = await resolveSharePage(searchParams);
  if (result.kind === 'invalid') notFound();
  return metadataFromShareLanding(result, canonicalPath);
}

export default async function SharePage({ searchParams }: SharePageProps) {
  const { result } = await resolveSharePage(searchParams);
  if (result.kind === 'invalid') notFound();
  return ShareLandingBackground({ result });
}
