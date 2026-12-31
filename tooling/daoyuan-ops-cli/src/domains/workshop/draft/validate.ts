import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor } from '../client';
import { WORKSHOP_VALIDATION_WAIT_MS, workshopDraftValidateContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeRun, validateRevision } from '../stages';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

export default defineOperation(workshopDraftValidateContract, Effect.fn('ops-cli.workshop.draft.validate')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const editor = yield* step(context, 'read-draft', readDraftEditor(client, input.draft));
  const revision = editor.draft.revision;
  const report = { target: input.target, draftId: input.draft, revision };
  if (!input.apply) {
    context.steps.skip('run-validation', `Plan only: rerun with --apply to validate revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false, validation: editor.validation === null ? null : describeRun(editor.validation) } };
  }
  const run = yield* step(context, 'run-validation', validateRevision(client, input.draft, revision, {
    timeoutMs: WORKSHOP_VALIDATION_WAIT_MS,
    signal: context.signal,
  }), { debug: { operation: 'workshop.draft.get', input: { target: input.target, draft: input.draft } } });
  return { status: 'passed', data: { ...report, applied: true, validation: describeRun(run) } };
}));
