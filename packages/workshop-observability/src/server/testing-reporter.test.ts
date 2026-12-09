import { beforeEach, expect, it } from 'vitest';

import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import {
  capturedWorkshopFailures,
  installCapturingWorkshopReporter,
  resetCapturedWorkshopFailures,
} from '@daoyuan/workshop-observability/testing';
import { mapAndReportWorkshopHttpFailure } from './reporter';

beforeEach(() => {
  installCapturingWorkshopReporter();
  resetCapturedWorkshopFailures();
});

it('captures a failure silently under the ID its response carries', () => {
  const error = new Error('registry read failed');
  const response = mapAndReportWorkshopHttpFailure(error, 'registry', 'read_packages', () => ({
    response: new Response(null, { status: 503 }),
    status: 503,
  }), new Request('https://workshop.example/workshop/api/registry/packages'));

  const [captured] = capturedWorkshopFailures();
  expect(captured).toMatchObject({ error, failure: { operation: 'read_packages', httpStatus: 503 } });
  expect(readFailureIdHeader(response.headers)).toBe(captured?.failure?.failureId);
});
