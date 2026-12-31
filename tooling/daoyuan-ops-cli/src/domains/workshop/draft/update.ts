import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor, updateDraftSection } from '../client';
import { workshopDraftUpdateContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { requireRevision } from '../stages';
import { step } from '../../../kernel/step';

export default defineOperation(workshopDraftUpdateContract, Effect.fn('ops-cli.workshop.draft.update')(function* (input, context) {
  const revision = Number(input.expectedRevision);
  const client = yield* operatorClient(input.target, context);
  yield* step(context, 'read-draft', Effect.gen(function* () {
    requireRevision((yield* readDraftEditor(client, input.draft)), revision, input.target);
  }));
  const body = yield* step(context, 'read-section-file', Effect.gen(function* () {
  return context.subject.provision.prepareUpdate(
    input.section, JSON.parse((yield* awaitPort(readFile(path.resolve(context.repositoryRoot, input.file), 'utf8')))), revision,
  );
}));
  const report = { target: input.target, draftId: input.draft, revision, section: input.section, value: body };
  if (!input.apply) {
    context.steps.skip('save-section', `Plan only: rerun with --apply to save ${input.section} at revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const saved = yield* step(context, 'save-section', updateDraftSection(client, input.draft, input.section, body), {
    debug: { operation: 'workshop.draft.get', input: { target: input.target, draft: input.draft } },
  });
  return { status: 'passed', data: { ...report, applied: true, revision: saved.revision, changed: saved.changed } };
}));
