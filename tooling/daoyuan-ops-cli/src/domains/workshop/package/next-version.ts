import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor } from '../client';
import { operatorClient } from '../../auth/operator-client';
import { workshopPackageNextVersionContract } from '../package-contract';
import { step } from '../../../kernel/step';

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

export default defineOperation(workshopPackageNextVersionContract, Effect.fn('ops-cli.workshop.package.next-version')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const report = {
    target: input.target,
    packageRecordId: input.packageRecordId,
    clientRequestId: input.clientRequestId,
  };
  if (!input.apply) {
    context.steps.skip('create-next-version', 'Plan only: rerun with --apply and the same --client-request-id');
    return { status: 'passed', data: { ...report, applied: false } };
  }

  const created = yield* step(context, 'create-next-version', Effect.gen(function* () {
  return (
    yield* awaitPort(client.json({
      method: 'POST',
      path: `/workshop/api/authoring/packages/${encodeURIComponent(input.packageRecordId)}/next-version`,
      body: { schemaVersion: 1, data: { clientRequestId: input.clientRequestId } },
      schema: nextVersionCreatedSchema,
      statuses: [200, 201],
    }))
  ).data.data;
}));
  const editor = yield* step(context, 'read-created-draft', readDraftEditor(client, created.draftId));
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
}));
