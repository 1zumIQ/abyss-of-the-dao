import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { defineOperation, defineOperationContract, eachWorker } from '../operation';
import { step } from '../step';

/** Runs once per fixture Worker; `--fail` names the Worker whose run fails. */
export const fixtureEachContract = defineOperationContract({
  id: 'test.each',
  summary: 'Fan-out fixture',
  input: z.strictObject({
    target: z.enum(['preview', 'production']),
    worker: z.enum(['alpha', 'beta']).optional(),
    fail: z.string().optional(),
    apply: z.boolean().default(false),
  }),
  mutating: false,
  runsIn: eachWorker(),
  timeoutMs: 10_000,
});

export default defineOperation(fixtureEachContract, Effect.fn('ops-cli.test.fixture-each')(function* (input, context) {
  yield* step(context, 'touch', input.fail === context.subject.name ? Effect.fail(new Error(`${context.subject.name} broke`)) : Effect.void);
  return { status: 'passed', data: { worker: context.subject.worker.workers[input.target], workspace: context.workspaceRoot } };
}));
