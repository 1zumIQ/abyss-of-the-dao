import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { publishedVersionOfStaticRoute } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export default function FortuneLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion } = yield* portStep(() => params);
    // Above every Suspense boundary of the segment: the version rule, and on
    // published Datasets the request's catalog and the version's manifest, so
    // unusable bytes fail the response status instead of a streamed shell.
    const version = yield* portStep(() => publishedVersionOfStaticRoute(rawVersion));
    // The route's static params reject this version; its not-found page renders here.
    if (version === null) return children;

    return (
      <WikiRouteHeader version={version} section="fortune">
        {children}
      </WikiRouteHeader>
    );
  }));
}
