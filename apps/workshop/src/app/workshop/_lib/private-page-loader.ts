import 'server-only';

import { notFound } from 'next/navigation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type WorkshopZoneEnvironment = Readonly<Record<string, string | undefined>>;

type PrivatePageLoader<Arguments extends readonly unknown[], Result> = (
  ...arguments_: Arguments
) => Promise<Result>;

export function requireWorkshopZone(
  environment: WorkshopZoneEnvironment = process.env,
): void {
  if (!isWorkshopZoneEnabled(environment)) notFound();
}

/**
 * Keeps private leaf loaders fail-closed even when a parallel layout is reused
 * during an App Router soft navigation.
 */
export function privateWorkshopPageLoader<
  Arguments extends readonly unknown[],
  Result,
>(
  load: PrivatePageLoader<Arguments, Result>,
): PrivatePageLoader<Arguments, Result> {
  return (...arguments_) => runPromise(Effect.gen(function* () {
    requireWorkshopZone();
    return yield* portStep(() => load(...arguments_));
  }));
}
