import { defineOperation } from '../../../kernel/operation';
import { CREATOR_VALIDATION_WAIT_MS, creatorDraftValidateContract } from '../contract';
import { describeRun, operatorClient, validateRevision } from '../../workshop/stages';
import { readDraftEditor } from '../../workshop/client';

export default defineOperation(creatorDraftValidateContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', () => readDraftEditor(client, input.draft));
  const revision = editor.draft.revision;
  const report = { target: input.target, draftId: input.draft, revision };
  if (!input.apply) {
    context.steps.skip('run-validation', `Plan only: rerun with --apply to validate revision ${revision}`);
    return {
      status: 'passed',
      data: { ...report, applied: false, validation: editor.validation === null ? null : describeRun(editor.validation) },
    };
  }
  const run = await context.steps.run('run-validation', () => validateRevision(client, input.draft, revision, {
    timeoutMs: CREATOR_VALIDATION_WAIT_MS,
    signal: context.signal,
  }));
  return { status: 'passed', data: { ...report, applied: true, runId: run.validationRunId, validation: describeRun(run) } };
});
