import { resolveCachedShortShareLanding } from '@/modules/catalog/sharing/server';
import { ShareLandingModal } from '../share-modal';

type ShareIdModalPageParams = {
  id: string;
};

type ShareIdModalPageProps = {
  params: Promise<ShareIdModalPageParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ShareIdModalPage({ params }: ShareIdModalPageProps) {
  const { id } = await params;
  const result = await resolveCachedShortShareLanding(id);
  if (result.kind !== 'ready') return null;

  return ShareLandingModal({ result });
}
