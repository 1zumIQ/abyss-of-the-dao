import { notFound } from 'next/navigation';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';
import { resolveWorkshopPublicSiteOrigin } from '@daoyuan/schema/workshop-runtime-environment';

import {
  EmbedAccessGate,
} from '../_components/EmbedAccessGate';

type WorkshopEmbedAccessGatePageProps = Readonly<{
  params: Promise<{ state: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}>;

export default async function WorkshopEmbedAccessGatePage({
  params,
  searchParams,
}: WorkshopEmbedAccessGatePageProps) {
  const { state } = await params;
  if (
    state !== 'unauthenticated'
    && state !== 'denied'
    && state !== 'unavailable'
  ) notFound();
  const returnTo = (await searchParams).returnTo;

  return (
    <EmbedAccessGate
      state={state}
      returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
      homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
      allowAccountSwitch={state === 'denied' && readWorkshopRuntimeEnvironment() === 'preview'}
    />
  );
}
