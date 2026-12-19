import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../../kernel/operation';
import { cancelEntryUpload, draftAdditions, importDraftEntries, readDraftEditor, readDraftEntries, uploadNativeEntry } from '../../client';
import { workshopDraftEntryImportContract } from '../../contract';
import { operatorClient, requireRevision } from '../../stages';
import { step } from '../../../../kernel/step';

export default defineOperation(workshopDraftEntryImportContract, Effect.fn('ops-cli.workshop.draft.entry.import')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  const editor = yield* step(context, 'read-draft', Effect.gen(function* () {
    const current = yield* readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    if (!current.permissions.canEdit) return yield* Effect.fail(failed(`Draft ${input.draft} is not editable`));
    return current;
  }));
  const entries = yield* step(context, 'read-entries', readDraftEntries(client, input.draft));
  const preview = yield* step(context, 'preview-import', Effect.gen(function* () {
    const text = yield* awaitPort(readFile(path.resolve(context.repositoryRoot, input.file), 'utf8'));
    return context.subject.provision.prepareImport({ text, existingEntries: draftAdditions(entries) });
  }));
  // Keep normalized source in the local artifact, not the stdout summary.
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('import-preview.json', preview));
  const report = {
    target: input.target, draftId: input.draft, revision, file: input.file,
    format: preview.format, counts: preview.counts, issues: preview.issues, canImport: preview.canImport,
  };
  if (!preview.canImport) return { status: 'failed', reason: 'Native JSON cannot be imported; inspect the preview issues', artifactPath, data: { ...report, applied: false } };
  if (!input.apply) {
    context.steps.skip('import-entries', `Plan only: rerun with --apply to append entries at revision ${revision}`);
    return { status: 'passed', artifactPath, data: { ...report, applied: false, package: editor.package } };
  }
  const prepared: Effect.Success<ReturnType<typeof uploadNativeEntry>>[] = [];
  const saved = yield* Effect.gen(function* () {
    for (const [index, resource] of preview.resources.entries()) {
      prepared.push(yield* step(context, `upload-entry-${index + 1}`, uploadNativeEntry(client, {
        draftId: input.draft, ...resource,
      })));
    }
    return yield* step(context, 'import-entries', importDraftEntries(client, input.draft, {
      schemaVersion: preview.commandVersion,
      data: {
        contentVersion: preview.contentVersion, expectedRevision: revision, mode: 'append',
        entries: preview.entries, resourceAttachments: prepared,
      },
    }), { debug: { operation: 'workshop.draft.get', input: { target: input.target, draft: input.draft } } });
  }).pipe(Effect.onError(() => Effect.forEach(prepared, (upload) => cancelEntryUpload(client, upload.uploadIntentId).pipe(
    // Cancelling the prepared uploads is cleanup after the import failed; that failure stays the operation's, and an intent left open expires on the server.
    Effect.ignore,
  ), { discard: true })));
  const readback = yield* step(context, 'read-imported-entries', readDraftEntries(client, input.draft));
  return { status: 'passed', artifactPath, data: { ...report, applied: true, revision: saved.revision, changed: saved.changed, entries: readback } };
}));
