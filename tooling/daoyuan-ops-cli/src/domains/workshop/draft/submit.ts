import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor } from '../client';
import { workshopDraftSubmitContract } from '../contract';
import { describeDraft, operatorClient, requireRevision, submitRevision } from '../stages';

export default defineOperation(workshopDraftSubmitContract, async (input, context) => {
  const revision = Number(input.expectedRevision);
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', async () => {
    const current = await readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    return current;
  });
  const report = { target: input.target, draftId: input.draft, revision };
  if (!input.apply) {
    context.steps.skip('submit-revision', `Plan only: rerun with --apply to submit revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false, draft: describeDraft(editor) } };
  }
  const submitted = await context.steps.run('submit-revision', () => submitRevision(client, input.draft, revision), {
    debug: { operation: 'workshop.draft.validate', input: { target: input.target, draft: input.draft } },
  });
  return { status: 'passed', data: {
    ...report, applied: true, ...submitted,
    reviewUrl: client.url(`/workshop/review/submissions/${submitted.submissionId}`),
  } };
});
