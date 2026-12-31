import { describe, expect, it } from 'vitest';

import type { AuthoringValidationView } from '../authoring-validation-state';
import {
  releaseSteps,
  releaseValidationView,
} from './VersionSubmissionWorkspace';
import {
  validationPollDelay,
  VALIDATION_POLL_INITIAL_DELAY_MS,
  VALIDATION_POLL_MAX_DELAY_MS,
} from '../data/validation-polling';

function completedValidation(overrides?: Partial<AuthoringValidationView>): AuthoringValidationView {
  return {
    purpose: 'draft_gate',
    validationRunId: '01890d57-02d8-7cc1-98a1-123456789abc',
    revision: 3,
    rulesetVersion: '2026.07',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'completed',
    summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
    canSubmit: true,
    ...overrides,
  } as AuthoringValidationView;
}

describe('validationPollDelay', () => {
  it('starts at 1500ms and backs off by 1.5x until the 6s cap', () => {
    expect(validationPollDelay(0)).toBe(VALIDATION_POLL_INITIAL_DELAY_MS);
    expect(validationPollDelay(1)).toBe(2_250);
    expect(validationPollDelay(2)).toBe(3_375);
    expect(validationPollDelay(3)).toBe(5_063);
    expect(validationPollDelay(4)).toBe(VALIDATION_POLL_MAX_DELAY_MS);
    expect(validationPollDelay(12)).toBe(VALIDATION_POLL_MAX_DELAY_MS);
  });
});

const rejection = { reason: '条目内容与简介不符。', feedback: [] };

describe('releaseSteps', () => {
  it.each([
    ['draft', null, ['current', 'todo', 'todo'], ['In progress', 'Not started', 'Not started']],
    ['awaiting_review', null, ['done', 'current', 'todo'], ['Done', 'In progress', 'Not started']],
    ['rejected', rejection, ['done', 'failed', 'todo'], ['Done', 'Rejected', 'Not started']],
    ['approved', null, ['done', 'done', 'current'], ['Done', 'Approved', 'In progress']],
    ['publishing', null, ['done', 'done', 'current'], ['Done', 'Approved', 'In progress']],
    ['publish_failed', null, ['done', 'done', 'failed'], ['Done', 'Approved', 'Failed']],
    ['published', null, ['done', 'done', 'done'], ['Done', 'Approved', 'Published']],
  ] as const)('shows the edit, review and publish steps of a work in %s', (stage, answered, states, statuses) => {
    const steps = releaseSteps({ stage, rejection: answered });
    expect(steps.map((step) => step.id)).toEqual(['edit', 'review', 'publish']);
    expect(steps.map((step) => step.state)).toEqual(states);
    expect(steps.map((step) => step.status)).toEqual(statuses);
  });

  it('keeps the rejection a revision answers on the review step', () => {
    expect(releaseSteps({ stage: 'draft', rejection }).map((step) => step.state)).toEqual(['done', 'failed', 'todo']);
    expect(releaseSteps({ stage: 'published', rejection }).map((step) => step.state)).toEqual(['done', 'failed', 'done']);
  });
});

describe('releaseValidationView', () => {
  it('asks for a validation before any run', () => {
    expect(releaseValidationView(null, false, 3)).toEqual({
      label: 'Not validated',
      variant: 'outline',
      text: 'Validate, then submit for review. Editing is locked during review.',
      failed: false,
    });
  });

  it('reads a running validation as Validating…', () => {
    const view = releaseValidationView(completedValidation({ status: 'running', canSubmit: false }), false, 3);
    expect(view).toMatchObject({ label: 'Validating…', variant: 'outline' });
  });

  it('counts the errors of a failed gate and points to Issues', () => {
    const failed = completedValidation({
      summary: { errorCount: 3, warningCount: 0, infoCount: 0, gate: 'blocked' },
      canSubmit: false,
    } as Partial<AuthoringValidationView>);
    expect(releaseValidationView(failed, false, 3)).toEqual({
      label: 'Failed',
      variant: 'destructive',
      text: '3 errors to fix. Open Issues, fix them, then validate again.',
      failed: true,
    });
    const one = completedValidation({
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' },
      canSubmit: false,
    } as Partial<AuthoringValidationView>);
    expect(releaseValidationView(one, false, 3).text).toBe('1 error to fix. Open Issues, fix it, then validate again.');
  });

  it('marks a passed report for an older revision as expired', () => {
    const view = releaseValidationView(completedValidation({ matchesDraftRevision: false }), false, 4);
    expect(view).toMatchObject({ label: 'Report expired', variant: 'warning', failed: false });
  });

  it('shows a passing submission as Submitted', () => {
    const view = releaseValidationView(completedValidation({ purpose: 'submission_evidence', canSubmit: false }), false, 3);
    expect(view).toMatchObject({ label: 'Submitted', variant: 'secondary', text: 'Editing is locked during review.' });
  });

  it('is ready to submit after a current pass', () => {
    expect(releaseValidationView(completedValidation(), false, 3)).toMatchObject({
      label: 'Passed',
      variant: 'success',
      text: 'Ready to submit for review.',
    });
  });
});
