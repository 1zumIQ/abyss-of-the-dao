import { notFound } from 'next/navigation';
import {
  readWorkshopRuntimeEnvironment,
  resolveWorkshopPublicSiteOrigin,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  EmbedAccessGate,
} from '../_components/EmbedAccessGate';

type WorkshopEmbedAccessGatePageProps = Readonly<{
  params: Promise<{ state: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}>;

export default function WorkshopEmbedAccessGatePage({
  params,
  searchParams,
}: WorkshopEmbedAccessGatePageProps) {
  return runPromise(Effect.gen(function* () {
    const { state } = yield* portStep(() => params);
    if (
      state !== 'unauthenticated'
      && state !== 'denied'
      && state !== 'unavailable'
    ) notFound();
    const returnTo = (yield* portStep(() => searchParams)).returnTo;

    return (
      <EmbedAccessGate
        state={state}
        returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
        homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
        allowAccountSwitch={state === 'denied' && readWorkshopRuntimeEnvironment() === 'preview'}
      />
    );
  }));
}
