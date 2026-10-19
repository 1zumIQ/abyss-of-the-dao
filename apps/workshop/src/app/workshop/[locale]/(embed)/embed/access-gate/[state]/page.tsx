import { notFound } from 'next/navigation';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';
import { resolveWorkshopPublicSiteOrigin } from '@/platform/runtime-environment';

import {
  WorkshopEmbedAccessGate,
} from '../_components/WorkshopEmbedAccessGate';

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
    <WorkshopEmbedAccessGate
      state={state}
      returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
      homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
      allowAccountSwitch={state === 'denied' && readWorkshopRuntimeEnvironment() === 'preview'}
    />
  );
}
