import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../../kernel/operation';
import { cancelEntryUpload, importDraftEntries, readDraftEditor, readDraftEntries, uploadNativeEntry } from '../../client';
import { workshopDraftEntryImportContract } from '../../contract';
import { operatorClient, requireRevision } from '../../stages';

export default defineOperation(workshopDraftEntryImportContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  const editor = await context.steps.run('read-draft', async () => {
    const current = await readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    if (!current.permissions.canEdit) throw failed(`Draft ${input.draft} is not editable`);
    return current;
  });
  const entries = await context.steps.run('read-entries', () => readDraftEntries(client, input.draft));
  const preview = await context.steps.run('preview-import', async () => {
    const text = await readFile(path.resolve(context.repositoryRoot, input.file), 'utf8');
    return context.subject.provision.prepareImport({ text, existingEntries: entries });
  });
  // Keep normalized source in the local artifact, not the stdout summary.
  const artifactPath = await context.artifacts.writeJson('import-preview.json', preview);
  const report = {
    target: input.target, draftId: input.draft, revision, file: input.file,
    format: preview.format, counts: preview.counts, issues: preview.issues, canImport: preview.canImport,
  };
  if (!preview.canImport) return { status: 'failed', reason: 'Native JSON cannot be imported; inspect the preview issues', artifactPath, data: { ...report, applied: false } };
  if (!input.apply) {
    context.steps.skip('import-entries', `Plan only: rerun with --apply to append entries at revision ${revision}`);
    return { status: 'passed', artifactPath, data: { ...report, applied: false, package: editor.package } };
  }
  const prepared: Awaited<ReturnType<typeof uploadNativeEntry>>[] = [];
  let saved: Awaited<ReturnType<typeof importDraftEntries>>;
  try {
    for (const [index, resource] of preview.resources.entries()) {
      prepared.push(await context.steps.run(`upload-entry-${index + 1}`, () => uploadNativeEntry(client, {
        draftId: input.draft, ...resource,
      })));
    }
    saved = await context.steps.run('import-entries', () => importDraftEntries(client, input.draft, {
      schemaVersion: preview.commandVersion,
      data: {
        contentVersion: preview.contentVersion, expectedRevision: revision, mode: 'append',
        entries: preview.entries, resourceAttachments: prepared,
      },
    }), { debug: { operation: 'workshop.draft.get', input: { target: input.target, draft: input.draft } } });
  } catch (error) {
    for (const upload of prepared) {
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Cancelling the prepared uploads is cleanup after the import failed; that failure is rethrown below, and an intent left open expires on the server.
      await cancelEntryUpload(client, upload.uploadIntentId).catch(() => undefined);
    }
    throw error;
  }
  const readback = await context.steps.run('read-imported-entries', () => readDraftEntries(client, input.draft));
  return { status: 'passed', artifactPath, data: { ...report, applied: true, revision: saved.revision, changed: saved.changed, entries: readback } };
});
