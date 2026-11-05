import { z } from 'zod';

import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor } from '../client';
import { operatorClient } from '../stages';
import { workshopPackageNextVersionContract } from '../package-contract';

const nextVersionCreatedSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    packageRecordId: z.uuidv7(),
    packageId: z.string().min(1),
    workItemId: z.uuidv7(),
    draftId: z.uuidv7(),
    revision: z.literal(0),
    baseReleaseId: z.uuidv7(),
    baseVersion: z.string().min(1),
  }),
});

export default defineOperation(workshopPackageNextVersionContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const report = {
    target: input.target,
    packageRecordId: input.packageRecordId,
    clientRequestId: input.clientRequestId,
  };
  if (!input.apply) {
    context.steps.skip('create-next-version', 'Plan only: rerun with --apply and the same --client-request-id');
    return { status: 'passed', data: { ...report, applied: false } };
  }

  const created = await context.steps.run('create-next-version', async () => (
    await client.json({
      method: 'POST',
      path: `/workshop/api/authoring/packages/${encodeURIComponent(input.packageRecordId)}/next-version`,
      body: { schemaVersion: 1, data: { clientRequestId: input.clientRequestId } },
      schema: nextVersionCreatedSchema,
      statuses: [200, 201],
    })
  ).data.data);
  const editor = await context.steps.run('read-created-draft', () => readDraftEditor(client, created.draftId));
  return {
    status: 'passed',
    data: {
      ...report,
      applied: true,
      baseReleaseId: created.baseReleaseId,
      baseVersion: created.baseVersion,
      draftId: created.draftId,
      revision: editor.draft.revision,
      stage: editor.stage,
      editorUrl: client.url(`/workshop/drafts/${created.draftId}`),
    },
  };
});
