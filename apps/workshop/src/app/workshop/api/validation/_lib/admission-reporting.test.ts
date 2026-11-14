import { afterEach, describe, expect, it } from 'vitest';

import { WorkshopValidationError } from '@daoyuan/validation/domain';
import { WorkshopValidationAdmissionError } from '@daoyuan/validation/server/admission-error';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import { createWorkshopValidationHttpHandlers } from './handlers';
import { workshopValidationHttpErrorSchemaV1 } from './http';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const origin = 'https://daoyuan.example';

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe.each(['validateDraft', 'submitDraft'] as const)('%s admission reporting', (operation) => {
  it.each([
    'VALIDATION_RATE_LIMITED',
    'VALIDATION_CAPACITY_EXCEEDED',
    'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
  ] as const)('returns the same %s classification and reference as its report', async (code) => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const reject = (): Promise<never> => runFailurePhase('validation_admission', async () => {
      throw code === 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED'
        ? new WorkshopValidationError(code, 'private quota detail')
        : new WorkshopValidationAdmissionError(60, code);
    });
    const handlers = createWorkshopValidationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: origin },
      getRequestService: () => ({ validateDraft: reject, submitDraft: reject }),
    });
    const suffix = operation === 'validateDraft' ? 'validation-runs' : 'submissions';
    const request = new Request(`${origin}/workshop/api/drafts/${draftId}/${suffix}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ schemaVersion: 1, data: { expectedRevision: 7 } }),
    });
    const response = await handlers[operation](request, Promise.resolve({ draftId }));
    const body = workshopValidationHttpErrorSchemaV1.parse(await response.json());
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      httpCode: code,
      httpStatus: response.status,
      method: 'POST',
      error: {
        kind: code === 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED'
          ? 'WorkshopValidationError'
          : 'WorkshopValidationAdmissionError',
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
