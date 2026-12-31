import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor } from '../client';
import { workshopDraftSubmitContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeDraft, requireRevision, submitRevision } from '../stages';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

export default defineOperation(workshopDraftSubmitContract, Effect.fn('ops-cli.workshop.draft.submit')(function* (input, context) {
  const revision = Number(input.expectedRevision);
  const client = yield* operatorClient(input.target, context);
  const editor = yield* step(context, 'read-draft', Effect.gen(function* () {
    const current = yield* readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    return current;
  }));
  const report = { target: input.target, draftId: input.draft, revision };
  if (!input.apply) {
    context.steps.skip('submit-revision', `Plan only: rerun with --apply to submit revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false, draft: describeDraft(editor) } };
  }
  const submitted = yield* step(context, 'submit-revision', submitRevision(client, input.draft, revision), {
    debug: { operation: 'workshop.draft.validate', input: { target: input.target, draft: input.draft } },
  });
  return { status: 'passed', data: {
    ...report, applied: true, ...submitted,
    reviewUrl: client.url(`/workshop/review/submissions/${submitted.submissionId}`),
  } };
}));
