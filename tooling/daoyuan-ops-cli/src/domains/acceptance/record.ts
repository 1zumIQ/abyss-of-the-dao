import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { acceptanceRecordContract } from './contract';
import { checkStatusOfRun, summarizeRun } from './render';
import { updateAcceptance, withAttempt } from './store';

export default defineOperation(acceptanceRecordContract, async (input, context) => {
  if ((input.reusedFrom === undefined) !== (input.reusedIdentity === undefined)) {
    throw failed('Reused evidence needs both --reused-from and --reused-identity');
  }
  const run = input.run ? await context.steps.run('read-run', () => summarizeRun(context.repositoryRoot, context.environment, input.run!)) : undefined;
  if (run?.state === 'missing') throw failed(`No outcome for run ${input.run}`);
  const status = input.status ?? (run ? checkStatusOfRun(run) : undefined);
  if (!status) throw failed('Pass --status, or --run to derive it from a recorded run');
  const record = await context.steps.run('write-record', () => updateAcceptance(context.repositoryRoot, context.environment, input.acceptance, (current) => {
    if (!current) throw failed(`No acceptance record ${input.acceptance}; start it with daoyuan acceptance start`);
    return withAttempt(current, input.check, {
      status,
      recordedAt: new Date().toISOString(),
      ...(input.run ? { runId: input.run } : {}),
      evidence: input.evidence ?? [],
      ...(input.detail ? { detail: input.detail } : {}),
      ...(input.reusedFrom ? { reused: { source: input.reusedFrom, identity: input.reusedIdentity! } } : {}),
    }, input.command ? { command: input.command } : {});
  }, context));
  return { status: 'passed', data: { acceptance: record.id, check: input.check, status, attempts: record.checks[input.check]!.attempts.length, ...(run ? { run } : {}) } };
});
