import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WIKI_GENERATION_MAX_WRITING_LANES } from '@daoyuan/wiki-authoring/agent/generation';

import { cloudflareWorkflowInstanceId } from './workflow-instance-id';
import { workshopWorkflowInstanceId, type WorkshopWorkflowExecution } from './workflow-start';

// Cloudflare Workflows custom instance IDs: letters, digits, `_` and `-`, at most 100 characters, not starting with `-`.
const CLOUDFLARE_INSTANCE_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/u;

const executionArb: fc.Arbitrary<WorkshopWorkflowExecution> = fc.oneof(
  fc.uuid({ version: 7 }).map((validationRunId) => ({ kind: 'validation' as const, validationRunId })),
  fc.tuple(fc.uuid({ version: 7 }), fc.uuid({ version: 7 })).map(([releasePublicationId, attemptId]) => ({
    kind: 'publication' as const,
    releasePublicationId,
    attemptId,
  })),
  fc.uuid({ version: 7 }).map((attemptId) => ({ kind: 'script_review' as const, attemptId })),
  fc.tuple(fc.uuid({ version: 4 }), fc.nat(WIKI_GENERATION_MAX_WRITING_LANES)).map(([runId, lane]) => ({
    kind: 'wiki_generation' as const,
    runId,
    lane,
  })),
);

/** The identity of one execution within its Workflow binding. */
function identity(execution: WorkshopWorkflowExecution): string {
  switch (execution.kind) {
    case 'validation': return execution.validationRunId;
    case 'publication': return execution.attemptId;
    case 'script_review': return execution.attemptId;
    case 'wiki_generation': return `${execution.runId}#${execution.lane}`;
  }
}

describe('Cloudflare Workflow instance IDs', () => {
  it('gives every Workshop execution an ID Cloudflare accepts, distinct for distinct executions of one binding', () => {
    fc.assert(
      fc.property(fc.uniqueArray(executionArb, { minLength: 2, maxLength: 8, selector: (execution) => `${execution.kind}:${identity(execution)}` }), (executions) => {
        const seen = new Map<string, string>();
        for (const execution of executions) {
          const id = workshopWorkflowInstanceId(execution);
          expect(id).toMatch(CLOUDFLARE_INSTANCE_ID);
          const key = `${execution.kind}:${id}`;
          expect(seen.get(key), key).toBeUndefined();
          seen.set(key, identity(execution));
        }
      }),
      { numRuns: 200, seed: 20261230 },
    );
  });

  it('never returns an ID outside the provider grammar for any business ID', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('validation' as const, 'wiki-generation' as const),
        fc.oneof(fc.string({ maxLength: 120 }), fc.stringMatching(/^[A-Za-z0-9_-]{0,110}$/u)),
        (kind, businessId) => {
          let id: string;
          try {
            id = cloudflareWorkflowInstanceId(kind, businessId);
          } catch (error) {
            expect(error).toBeInstanceOf(TypeError);
            return;
          }
          expect(id).toBe(`${kind}-${businessId}`);
          expect(id).toMatch(CLOUDFLARE_INSTANCE_ID);
          expect(businessId.length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 300, seed: 20261231 },
    );
  });
});
