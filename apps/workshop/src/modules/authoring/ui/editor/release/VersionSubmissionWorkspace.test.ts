import { describe, expect, it } from 'vitest';

import type { AuthoringValidationView } from '../authoring-validation-state';
import {
  releasePipelineSteps,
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

const NO_FLOW = {
  submission: null,
  rejection: null,
  publication: null,
} as const;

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

describe('releasePipelineSteps', () => {
  it('keeps every step pending for a fresh draft without validation', () => {
    const steps = releasePipelineSteps({
      validation: null,
      currentRevision: 3,
      ...NO_FLOW,
    });
    expect(steps.map((step) => step.id)).toEqual(['validation', 'review', 'publish']);
    expect(steps.map((step) => step.state)).toEqual(['pending', 'pending', 'pending']);
  });

  it('marks a passed current validation as done', () => {
    const steps = releasePipelineSteps({
      validation: completedValidation(),
      currentRevision: 3,
      ...NO_FLOW,
    });
    expect(steps[0]).toMatchObject({ state: 'done', detail: null });
  });

  it('marks a queued run as current', () => {
    const steps = releasePipelineSteps({
      validation: completedValidation({ status: 'queued', canSubmit: false }),
      currentRevision: 3,
      ...NO_FLOW,
    });
    expect(steps[0]).toMatchObject({ state: 'current', detail: null });
  });

  it('leaves validation status copy to the complete validation card', () => {
    const steps = releasePipelineSteps({
      validation: completedValidation({ matchesDraftRevision: false }),
      currentRevision: 4,
      ...NO_FLOW,
    });
    expect(steps[0]).toMatchObject({ state: 'current', detail: null });
  });

  it('lights the review step with the submission time once submitted', () => {
    const submittedAt = '2026-07-19T10:00:00.000Z';
    const steps = releasePipelineSteps({
      validation: completedValidation({
        purpose: 'submission_evidence',
        canSubmit: false,
      }),
      currentRevision: 3,
      submission: {
        submissionId: '01890d57-02d8-7cc1-98a1-123456789abc',
        version: '1.2.0',
        submittedAt,
      },
      rejection: null,
      publication: null,
    });
    expect(steps.map((step) => step.state)).toEqual(['done', 'current', 'pending']);
    expect(steps[1]?.timestamp).toBe(submittedAt);
  });

  it('marks the review step as failed with a rejection', () => {
    const steps = releasePipelineSteps({
      validation: null,
      currentRevision: 3,
      submission: {
        submissionId: '01890d57-02d8-7cc1-98a1-123456789abc',
        version: '1.2.0',
        submittedAt: '2026-07-19T10:00:00.000Z',
      },
      rejection: { reason: '条目内容与简介不符。', feedback: [] },
      publication: null,
    });
    expect(steps[1]).toMatchObject({ state: 'failed', timestamp: null });
    expect(steps[2]?.state).toBe('pending');
  });

  it('follows the publication through running, failed, and succeeded states', () => {
    const base = {
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789abc',
      version: '1.2.0',
      failure: null,
      createdAt: '2026-07-19T11:00:00.000Z',
      updatedAt: '2026-07-19T11:05:00.000Z',
    };
    const running = releasePipelineSteps({
      validation: null,
      currentRevision: 3,
      submission: null,
      rejection: null,
      publication: { ...base, status: 'running' },
    });
    expect(running.map((step) => step.state)).toEqual(['pending', 'done', 'current']);
    expect(running[2]?.timestamp).toBe(base.updatedAt);

    const failed = releasePipelineSteps({
      validation: null,
      currentRevision: 3,
      submission: null,
      rejection: null,
      publication: { ...base, status: 'failed' },
    });
    expect(failed[2]?.state).toBe('failed');

    const succeeded = releasePipelineSteps({
      validation: null,
      currentRevision: 3,
      submission: null,
      rejection: null,
      publication: { ...base, status: 'succeeded' },
    });
    expect(succeeded.map((step) => step.state)).toEqual(['pending', 'done', 'done']);
  });
});
