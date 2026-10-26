import { AccessGateState } from '@daoyuan/workshop-governance/access/ui';
import { resolveWorkshopPublicSiteOrigin } from '@daoyuan/schema/workshop-runtime-environment';

export default async function WorkshopAccessGateUnavailablePage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <AccessGateState
    state="unavailable"
    returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
    homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
  />;
}
