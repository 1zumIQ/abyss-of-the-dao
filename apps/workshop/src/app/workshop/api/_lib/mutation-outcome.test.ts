import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import { projectWorkshopPublisherAdminHttpError } from '@/app/workshop/api/admin/_lib/http';
import { projectWorkshopReviewHttpError } from '@/app/workshop/api/review/_lib/http';
import { projectWorkshopScriptReviewHttpError } from '@/app/workshop/api/review/_lib/script-review-http';
import { projectWorkshopPublicationHttpError } from '@/app/workshop/api/review/publications/_lib/http';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  capturedWorkshopFailures,
  installCapturingWorkshopReporter,
  resetCapturedWorkshopFailures,
} from '@daoyuan/workshop-observability/testing';

import { respondWorkshopRoute, type WorkshopRouteProjection } from './http-effect';

async function respond(error: unknown, project: WorkshopRouteProjection) {
  resetCapturedWorkshopFailures();
  installCapturingWorkshopReporter();
  const response = await respondWorkshopRoute('review', Effect.fail(error), {
    request: new Request('https://example.test/workshop/api/review', { method: 'POST' }),
    subsystem: 'review',
    operation: 'decide_submission',
    project,
  });
  const [report] = capturedWorkshopFailures();
  return { body: await response!.json() as { data: { outcomeUnknown?: boolean } }, failure: report!.failure };
}

describe('the recorded outcome of a mutation', () => {
  it.each([
    ['review decision', projectWorkshopReviewHttpError],
    ['script review retry', projectWorkshopScriptReviewHttpError],
    ['publication retry', projectWorkshopPublicationHttpError],
    ['administration', projectWorkshopPublisherAdminHttpError],
  ] as const)('is unknown for a %s that may have committed, as its response says', async (_name, project) => {
    const unknown = await respond(new WorkshopMutationOutcomeUnknownError(new Error('response lost')), project);
    expect(unknown.body.data.outcomeUnknown).toBe(true);
    expect(unknown.failure).toMatchObject({ outcome: 'unknown', error: { kind: 'WorkshopMutationOutcomeUnknownError' } });

    const failed = await respond(new Error('private failure'), project);
    expect(failed.body.data.outcomeUnknown ?? false).toBe(false);
    expect(failed.failure).not.toHaveProperty('outcome');
  });
});
