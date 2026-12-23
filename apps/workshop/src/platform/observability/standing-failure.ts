import 'server-only';

import * as Data from 'effect/Data';

import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

/** Configuration that keeps an enabled route closed. The route still answers 404; only this report says why. */
export class WorkshopRouteConfigurationInvalid extends Data.TaggedError('WorkshopRouteConfigurationInvalid')<{
  readonly reason: string;
}> {}

const reportOnce = createRepeatedFailures<void>();

/**
 * A warning for a state every request meets until an operator or a provider
 * changes it, such as a missing secret or a flag service outage. Each isolate
 * reports one operation, subject and reason once per window, because the caller
 * already answers with its closed state and a report per request would bury
 * the rest.
 */
export function reportStandingFailure(
  error: unknown,
  { subject, ...context }: Pick<Parameters<typeof reportWorkshopFailure>[1], 'boundary' | 'subsystem' | 'operation'> & Readonly<{
    /** The fixed name of what is unavailable, such as a flag key or a route's component. */
    subject: string;
  }>,
  request?: Request,
): void {
  const projection = projectWorkshopError(error);
  reportOnce(`${context.operation}:${subject}:${projection.reason}`, () => {
    reportWorkshopFailure(error, {
      ...context,
      level: 'warning',
      errorProjection: { ...projection, field: subject },
    }, request);
  });
}
