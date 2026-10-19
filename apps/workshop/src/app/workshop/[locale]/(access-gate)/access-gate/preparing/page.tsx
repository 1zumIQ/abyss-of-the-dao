import { WorkshopAccessGateState } from '@/modules/access/ui';
import { resolveWorkshopPublicSiteOrigin } from '@/platform/runtime-environment';

export default async function WorkshopAccessGatePreparingPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <WorkshopAccessGateState
    state="preparing"
    returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
    homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
  />;
}
