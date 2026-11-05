import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { creatorDraftSubmitContract } from '../contract';
import { describeDraft, operatorClient, submitRevision } from '../../workshop/stages';
import { readDraftEditor } from '../../workshop/client';

export default defineOperation(creatorDraftSubmitContract, async (input, context) => {
  const revision = Number(input.expectedRevision);
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', async () => {
    const current = await readDraftEditor(client, input.draft);
    if (current.draft.revision !== revision) {
      throw failed(`Draft ${input.draft} is at revision ${current.draft.revision}, not ${revision}`, {
        debug: { operation: 'creator.draft.get', input: { target: input.target, draft: input.draft } },
      });
    }
    return current;
  });
  const report = { target: input.target, draftId: input.draft, revision };
  if (!input.apply) {
    context.steps.skip('submit-revision', `Plan only: rerun with --apply to submit revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false, draft: describeDraft(editor) } };
  }
  const submitted = await context.steps.run('submit-revision', () => submitRevision(client, input.draft, revision), {
    debug: { operation: 'creator.draft.validate', input: { target: input.target, draft: input.draft } },
  });
  return { status: 'passed', data: { ...report, applied: true, ...submitted } };
});
