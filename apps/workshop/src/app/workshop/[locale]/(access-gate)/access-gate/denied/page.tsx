import { AccessGateState } from '@daoyuan/workshop-governance/access/ui';
import { resolveWorkshopPublicSiteOrigin } from '@daoyuan/schema/workshop-runtime-environment';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';

export default async function WorkshopAccessGateDeniedPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <AccessGateState
    state="denied"
    returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
    homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
    allowAccountSwitch={readWorkshopRuntimeEnvironment() === 'preview'}
  />;
}
