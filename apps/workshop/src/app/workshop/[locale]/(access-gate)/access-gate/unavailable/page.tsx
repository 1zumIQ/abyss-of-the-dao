import { AccessGateState } from '@daoyuan/workshop-client/access-gate';
import { resolveWorkshopPublicSiteOrigin } from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export default function WorkshopAccessGateUnavailablePage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  return runPromise(Effect.gen(function* () {
    const { returnTo } = yield* portStep(() => searchParams);
    return <AccessGateState
      state="unavailable"
      returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'}
      homeOrigin={resolveWorkshopPublicSiteOrigin(process.env)}
    />;
  }));
}
