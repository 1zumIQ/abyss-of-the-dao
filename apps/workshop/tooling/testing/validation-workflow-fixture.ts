import { vi, type Mocked } from 'vitest';

import {
  installWorkshopValidationWorkflowStepService,
  type WorkshopValidationWorkflowStepService,
} from './validation-workflow-step-service';

export const validationWorkflowTestRunId =
  '01890d57-02d8-7cc1-98a1-123456789abe';

export const validationWorkflowTestTerminalRun = Object.freeze({
  validationRunId: validationWorkflowTestRunId,
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789abf',
  draftId: '01890d57-02d8-7cc1-98a1-123456789abc',
  revision: 7,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: 'test-v1',
  rulesetManifestHash: 'c'.repeat(64),
  staleReasons: [],
  isStale: false,
  status: 'failed' as const,
  queuedAt: '2026-07-18T00:00:00.000Z',
  startedAt: '2026-07-18T00:00:01.000Z',
  failedAt: '2026-07-18T00:00:02.000Z',
  report: {
    validationRunId: validationWorkflowTestRunId,
    snapshotId: '01890d57-02d8-7cc1-98a1-123456789abf',
    draftId: '01890d57-02d8-7cc1-98a1-123456789abc',
    revision: 7,
    sourceDraftHash: 'd'.repeat(64),
    snapshotHash: 'a'.repeat(64),
    catalogHash: 'b'.repeat(64),
    rulesetVersion: 'test-v1',
    rulesetManifestHash: 'c'.repeat(64),
    status: 'failed' as const,
    failure: {
      code: 'rule_execution_timed_out' as const,
      message: 'Execution budget exhausted',
      retryable: false,
    },
  },
  canSubmit: false as const,
});

export type ValidationWorkflowTestPhase = 'execute' | 'settle';

export type ValidationWorkflowTestContext = Readonly<{
  service: Mocked<WorkshopValidationWorkflowStepService>;
  order: ValidationWorkflowTestPhase[];
}>;

export function installValidationWorkflowTestContext():
ValidationWorkflowTestContext {
  const order: ValidationWorkflowTestPhase[] = [];
  const service = {
    executeValidationAttempt: vi.fn(async () => {
      order.push('execute');
      return {
        kind: 'settled' as const,
        run: validationWorkflowTestTerminalRun,
      };
    }),
    settleValidationRun: vi.fn(async () => {
      order.push('settle');
      return {
        kind: 'settled' as const,
        run: validationWorkflowTestTerminalRun,
      };
    }),
  } as Mocked<WorkshopValidationWorkflowStepService>;

  installWorkshopValidationWorkflowStepService(service);
  return Object.freeze({ service, order });
}
