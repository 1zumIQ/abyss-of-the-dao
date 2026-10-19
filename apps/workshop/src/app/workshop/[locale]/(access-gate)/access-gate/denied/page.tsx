import { WorkshopAccessGateState } from '@/modules/access/ui';
import { resolveWorkshopPublicSiteOrigin } from '@/platform/runtime-environment';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';

export default async function WorkshopAccessGateDeniedPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <WorkshopAccessGateState
    state="denied"
    returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
    homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
    allowAccountSwitch={readWorkshopRuntimeEnvironment() === 'preview'}
  />;
}
