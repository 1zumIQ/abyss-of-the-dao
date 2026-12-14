import { resolveCachedShortShareLanding } from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { ShareLandingModal } from '../share-modal';

type ShareIdModalPageParams = {
  id: string;
};

type ShareIdModalPageProps = {
  params: Promise<ShareIdModalPageParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function ShareIdModalPage({ params }: ShareIdModalPageProps) {
  return runPromise(Effect.gen(function* () {
    const { id } = yield* portStep(() => params);
    const result = yield* portStep(() => resolveCachedShortShareLanding(id));
    return yield* portStep(() => ShareLandingModal({ result }));
  }));
}
