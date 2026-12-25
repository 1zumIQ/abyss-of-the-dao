import type { ReactNode } from 'react';
import { requirePublishedVersion } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The version rule for every embed, and on published Datasets the request's
 * catalog and the version's manifest, before the embed renders.
 */
export default function EmbedVersionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    yield* portStep(() => requirePublishedVersion(routeParams.version));
    return children;
  }));
}
