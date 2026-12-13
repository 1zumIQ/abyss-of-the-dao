import {
  resolveCachedDirectShareLanding,
  searchParamsRecordToURLSearchParams,
} from '@/platform/sharing/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { ShareLandingModal } from './share-modal';

type ShareModalSearchParams = Record<string, string | string[] | undefined>;

type ShareModalPageProps = {
  searchParams?: Promise<ShareModalSearchParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function ShareModalPage({ searchParams }: ShareModalPageProps) {
  return runPromise(Effect.gen(function* () {
    const resolvedSearchParams = searchParams ? (yield* portStep(() => searchParams)) : {};
    const result = yield* portStep(() => resolveCachedDirectShareLanding(
      searchParamsRecordToURLSearchParams(resolvedSearchParams).toString(),
    ));
    return yield* portStep(() => ShareLandingModal({ result }));
  }));
}
