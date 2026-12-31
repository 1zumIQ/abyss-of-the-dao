import { defineOperation } from '../../../kernel/operation';
import { createPackageDraft, readDraftEditor } from '../client';
import { workshopPackageCreateContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeDraft } from '../stages';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

export default defineOperation(workshopPackageCreateContract, Effect.fn('ops-cli.workshop.package.create')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const report = { target: input.target, type: input.type, slug: input.slug, displayName: input.displayName, clientRequestId: input.clientRequestId };
  if (!input.apply) {
    context.steps.skip('create-package', 'Plan only: rerun with --apply and the same --client-request-id');
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const created = yield* step(context, 'create-package', createPackageDraft(client, input));
  const editor = yield* step(context, 'read-created-draft', readDraftEditor(client, created.draftId));
  return {
    status: 'passed',
    data: { ...report, applied: true, ...describeDraft(editor), editorUrl: client.url(`/workshop/drafts/${created.draftId}`) },
  };
}));
