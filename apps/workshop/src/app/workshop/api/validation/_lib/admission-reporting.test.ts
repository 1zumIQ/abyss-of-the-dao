import { describe, expect, it } from 'vitest';

import { WorkshopValidationError } from '@daoyuan/validation/domain';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import {
  collectFailureReports,
  enabledWorkshopEnvironment,
  jsonMutationRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopValidationHttpHandlers } from './handlers';
import { workshopValidationHttpErrorSchemaV1 } from './http';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';

describe.each(['validateDraft', 'submitDraft'] as const)('%s admission reporting', (operation) => {
  it('returns the same classification and reference as its report', async () => {
    const code = 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED';
    const reports = collectFailureReports();
    const reject = (): Promise<never> => runFailurePhase('validation_admission', async () => {
      throw new WorkshopValidationError(code, 'private quota detail');
    });
    const handlers = createWorkshopValidationHttpHandlers({
      environment: enabledWorkshopEnvironment,
      getRequestService: () => ({ validateDraft: reject, submitDraft: reject }),
    });
    const suffix = operation === 'validateDraft' ? 'validation-runs' : 'submissions';
    const request = jsonMutationRequest(
      `/workshop/api/drafts/${draftId}/${suffix}`,
      { schemaVersion: 1, data: { expectedRevision: 7 } },
    );
    const response = await handlers[operation](request, Promise.resolve({ draftId }));
    const body = workshopValidationHttpErrorSchemaV1.parse(await response.json());
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      httpCode: code,
      httpStatus: response.status,
      method: 'POST',
      error: {
        kind: 'WorkshopValidationError',
        code,
        phase: 'validation_admission',
        durationMs: expect.any(Number),
      },
    });
    expect(body.data.code).toBe(reports[0]!.httpCode);
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify({ body, report: reports[0] })).not.toContain('private quota detail');
  });
});
