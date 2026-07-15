import {
  resolveCachedDirectShareLanding,
  searchParamsRecordToURLSearchParams,
} from '@/modules/catalog/sharing/server';
import { ShareLandingModal } from './share-modal';

type ShareModalSearchParams = Record<string, string | string[] | undefined>;

type ShareModalPageProps = {
  searchParams?: Promise<ShareModalSearchParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ShareModalPage({ searchParams }: ShareModalPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const result = await resolveCachedDirectShareLanding(
    searchParamsRecordToURLSearchParams(resolvedSearchParams).toString(),
  );
  if (result.kind !== 'ready') return null;

  return ShareLandingModal({ result });
}
