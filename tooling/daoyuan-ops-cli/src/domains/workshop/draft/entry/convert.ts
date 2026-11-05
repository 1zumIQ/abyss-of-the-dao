import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../../kernel/operation';
import { contentDigest } from '../../../creator/artifact';
import { convertDraftEntry, readConversionEntry, readDraftEditor, readDraftEntries } from '../../client';
import { operatorClient, requireRevision } from '../../stages';
import { workshopDraftEntryConvertContract } from '../../contract';

export default defineOperation(workshopDraftEntryConvertContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  await context.steps.run('read-draft', async () => {
    const editor = await readDraftEditor(client, input.draft);
    requireRevision(editor, revision, input.target);
    if (editor.draft.draftId !== input.draft || editor.stage !== 'draft' || editor.draft.frozen || !editor.permissions.canEdit) {
      throw failed('The exact draft is not mutable by this operator');
    }
  });
  const before = await context.steps.run('read-entry', async () => {
    const entry = await readConversionEntry(client, input.draft, input.entryId);
    const entries = await readDraftEntries(client, input.draft);
    const summary = entries.find(candidate => candidate.entryId === input.entryId);
    if (entry.draftId !== input.draft || entry.entryId !== input.entryId || entry.revision !== revision
      || !summary || summary.type !== entry.entry.type) throw failed('The entry changed while reading its conversion plan');
    if (entry.entry.type === input.targetType) {
      throw failed('Only Worldbook and Character entries can convert to the other representation');
    }
    const expectedEntry = context.subject.provision.prepareConversion(entry.entry, input.targetType);
    return { entry, entries, label: summary.label, expectedEntry };
  });
  const beforePath = await context.artifacts.writeJson('before-entry.json', before);
  const report = { target: input.target, draftId: input.draft, entryId: input.entryId, expectedRevision: revision,
    label: before.label, beforeType: before.entry.entry.type, targetType: input.targetType,
    contentDigest: contentDigest(before.entry.entry.content), beforePath };
  if (!input.apply) {
    context.steps.skip('convert-entry', 'Plan only: rerun with --apply to convert this exact entry');
    return { status: 'passed', artifactPath: beforePath, data: { ...report, applied: false } };
  }
  const saved = await context.steps.run('convert-entry', () => convertDraftEntry(client, {
    draftId: input.draft, entryId: input.entryId, expectedRevision: revision, targetType: input.targetType,
  }));
  const after = await context.steps.run('verify-conversion', async () => {
    const entry = await readConversionEntry(client, input.draft, input.entryId);
    if (!saved.changed || saved.revision !== revision + 1 || entry.revision !== saved.revision
      || entry.draftId !== input.draft || entry.entryId !== input.entryId
      || entry.contentVersion !== before.entry.contentVersion
      || contentDigest(entry.entry) !== contentDigest(before.expectedEntry)) {
      throw failed('The converted entry did not read back with the expected identity and content');
    }
    return { entry };
  });
  const artifactPath = await context.artifacts.writeJson('conversion.json', { before, saved, after });
  return { status: 'passed', artifactPath, data: {
    ...report, applied: true, ...saved,
    contentPreserved: contentDigest(after.entry.entry.content) === report.contentDigest,
  } };
});
