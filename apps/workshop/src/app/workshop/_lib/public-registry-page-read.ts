import 'server-only';

import * as Effect from 'effect/Effect';
import { notFound } from 'next/navigation';

import { portStep } from '@daoyuan/effect-kit/ports';

import { isPublicRegistryNotFound } from './public-registry';

/** A public Registry read for a page: an unknown package, release or publisher answers the page's 404. */
export function publicRegistryPageRead<Result>(read: () => Promise<Result>): Effect.Effect<Result, unknown> {
  return portStep(() => read()).pipe(Effect.tapError((error) => Effect.sync(() => {
    if (isPublicRegistryNotFound(error)) notFound();
  })));
}
