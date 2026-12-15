import 'server-only';

import { projectWorkshopAuthoringReadModelError } from '@daoyuan/editor/authoring/server/read-model';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

/**
 * Reports why an editor shell shows its validation evidence as unavailable.
 * The shell itself still renders, so nothing else reports this failure.
 */
export function editorValidationUnavailableReporter(
  request: Request,
  routeType: 'render' | 'route',
): (error: unknown) => void {
  return (error) => {
    reportWorkshopFailure(error, {
      boundary: routeType === 'render' ? 'next-request' : 'http',
      subsystem: 'authoring',
      operation: 'read_editor_validation_evidence',
      routeType,
      method: request.method,
      errorProjection: projectWorkshopAuthoringReadModelError(error),
    }, request);
  };
}
