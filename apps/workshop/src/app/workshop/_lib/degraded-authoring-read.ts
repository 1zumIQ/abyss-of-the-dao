import 'server-only';

import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

type AuthoringReadRoute = 'render' | 'route';

function reportDegradedRead(error: unknown, operation: string, request: Request, routeType: AuthoringReadRoute): void {
  reportWorkshopFailure(error, {
    boundary: routeType === 'render' ? 'next-request' : 'http',
    subsystem: 'authoring',
    operation,
    routeType,
    method: request.method,
  }, request);
}

/**
 * Reports why an editor shell shows its validation evidence as unavailable.
 * The shell itself still renders, so nothing else reports this failure.
 */
export function editorValidationUnavailableReporter(
  request: Request,
  routeType: AuthoringReadRoute,
): (error: unknown) => void {
  return (error) => { reportDegradedRead(error, 'read_editor_validation_evidence', request, routeType); };
}

const repeatedCardFailures = createRepeatedFailures<void>();

/**
 * Reports why a dashboard card has no thumbnail. The page itself still
 * answers, and stored content that cannot be decoded fails on every read of
 * the page, so each kind of failure is reported once per window.
 */
export function dashboardCardUnreadableReporter(
  request: Request,
  routeType: AuthoringReadRoute,
): (error: unknown) => void {
  return (error) => {
    repeatedCardFailures(error instanceof Error ? error.message : 'unknown', () => {
      reportDegradedRead(error, 'read_dashboard_card_thumbnail', request, routeType);
    });
  };
}
