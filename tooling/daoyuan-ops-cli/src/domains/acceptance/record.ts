import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../kernel/operation';
import { acceptanceRecordContract } from './contract';
import { checkStatusOfRun, summarizeRun } from './render';
import { updateAcceptance, withAttempt } from './store';
import { step } from '../../kernel/step';

export default defineOperation(acceptanceRecordContract, Effect.fn('ops-cli.acceptance.record')(function* (input, context) {
  if ((input.reusedFrom === undefined) !== (input.reusedIdentity === undefined)) {
    return yield* Effect.fail(failed('Reused evidence needs both --reused-from and --reused-identity'));
  }
  const run = input.run ? (yield* step(context, 'read-run', summarizeRun(context.repositoryRoot, context.environment, input.run!))) : undefined;
  if (run?.state === 'missing') return yield* Effect.fail(failed(`No outcome for run ${input.run}`));
  const status = input.status ?? (run ? checkStatusOfRun(run) : undefined);
  if (!status) return yield* Effect.fail(failed('Pass --status, or --run to derive it from a recorded run'));
  const record = yield* step(context, 'write-record', updateAcceptance(context.repositoryRoot, context.environment, input.acceptance, (current) => {
    if (!current) throw failed(`No acceptance record ${input.acceptance}; start it with daoyuan acceptance start`);
    return withAttempt(current, input.check, {
      status,
      recordedAt: new Date().toISOString(),
      ...(input.run ? { runId: input.run } : {}),
      evidence: input.evidence ?? [],
      ...(input.detail ? { detail: input.detail } : {}),
      ...(input.reusedFrom ? { reused: { source: input.reusedFrom, identity: input.reusedIdentity! } } : {}),
    }, input.command ? { command: input.command } : {});
  }));
  return { status: 'passed', data: { acceptance: record.id, check: input.check, status, attempts: record.checks[input.check]!.attempts.length, ...(run ? { run } : {}) } };
}));
