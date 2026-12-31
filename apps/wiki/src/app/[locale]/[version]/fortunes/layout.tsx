import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { CatalogRouteLoadingState } from '@/app/composition/CatalogRouteLoading';
import { publishedVersionOfStaticRoute } from '@/platform/catalog';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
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
    // Before the page's content: the version rule, and on published Datasets
    // the request's catalog and the version's manifest, so unusable bytes fail
    // the response status.
    const version = yield* portStep(() => publishedVersionOfStaticRoute(rawVersion));
    // The route's static params reject this version; its not-found page renders here.
    if (version === null) return children;

    return (
      <WikiRouteHeader version={version} section="fortune">
        <NavigationSuspense key={version} fallback={<CatalogRouteLoadingState section="fortune" />}>
          {children}
        </NavigationSuspense>
      </WikiRouteHeader>
    );
  }));
}
