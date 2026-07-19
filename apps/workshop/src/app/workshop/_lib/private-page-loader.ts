import 'server-only';

import { notFound } from 'next/navigation';

type WorkshopZoneEnvironment = Readonly<Record<string, string | undefined>>;

type PrivatePageLoader<Arguments extends readonly unknown[], Result> = (
  ...arguments_: Arguments
) => Promise<Result>;

export function requireWorkshopZone(
  environment: WorkshopZoneEnvironment = process.env,
): void {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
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
  return async (...arguments_) => {
    requireWorkshopZone();
    return load(...arguments_);
  };
}
