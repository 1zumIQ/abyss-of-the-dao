import { defineOperation } from '../../../kernel/operation';
import { createPackageDraft, readDraftEditor } from '../client';
import { workshopPackageCreateContract } from '../contract';
import { describeDraft, operatorClient } from '../stages';

export default defineOperation(workshopPackageCreateContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const report = { target: input.target, type: input.type, slug: input.slug, displayName: input.displayName, clientRequestId: input.clientRequestId };
  if (!input.apply) {
    context.steps.skip('create-package', 'Plan only: rerun with --apply and the same --client-request-id');
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const created = await context.steps.run('create-package', () => createPackageDraft(client, input));
  const editor = await context.steps.run('read-created-draft', () => readDraftEditor(client, created.draftId));
  return {
    status: 'passed',
    data: { ...report, applied: true, ...describeDraft(editor), editorUrl: client.url(`/workshop/drafts/${created.draftId}`) },
  };
});
