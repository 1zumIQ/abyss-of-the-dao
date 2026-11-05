import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { readDraftEditor, updateDraftSection } from '../client';
import { workshopDraftUpdateContract } from '../contract';
import { operatorClient, requireRevision } from '../stages';

export default defineOperation(workshopDraftUpdateContract, async (input, context) => {
  const revision = Number(input.expectedRevision);
  const client = await operatorClient(input.target, context);
  await context.steps.run('read-draft', async () => {
    requireRevision(await readDraftEditor(client, input.draft), revision, input.target);
  });
  const body = await context.steps.run('read-section-file', async () => context.subject.provision.prepareUpdate(
    input.section, JSON.parse(await readFile(path.resolve(context.repositoryRoot, input.file), 'utf8')), revision,
  ));
  const report = { target: input.target, draftId: input.draft, revision, section: input.section, value: body };
  if (!input.apply) {
    context.steps.skip('save-section', `Plan only: rerun with --apply to save ${input.section} at revision ${revision}`);
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const saved = await context.steps.run('save-section', () => updateDraftSection(client, input.draft, input.section, body), {
    debug: { operation: 'workshop.draft.get', input: { target: input.target, draft: input.draft } },
  });
  return { status: 'passed', data: { ...report, applied: true, revision: saved.revision, changed: saved.changed } };
});
