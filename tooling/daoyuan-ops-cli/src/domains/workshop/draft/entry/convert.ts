import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../../kernel/operation';
import { contentDigest } from '../../../creator/artifact';
import { convertDraftEntry, draftAdditions, readConversionEntry, readDraftEditor, readDraftEntries } from '../../client';
import { operatorClient, requireRevision } from '../../stages';
import { workshopDraftEntryConvertContract } from '../../contract';
import { step } from '../../../../kernel/step';

export default defineOperation(workshopDraftEntryConvertContract, Effect.fn('ops-cli.workshop.draft.entry.convert')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  yield* step(context, 'read-draft', Effect.gen(function* () {
    const editor = yield* readDraftEditor(client, input.draft);
    requireRevision(editor, revision, input.target);
    if (editor.draft.draftId !== input.draft || editor.stage !== 'draft' || editor.draft.frozen || !editor.permissions.canEdit) {
      return yield* Effect.fail(failed('The exact draft is not mutable by this operator'));
    }
  }));
  const before = yield* step(context, 'read-entry', Effect.gen(function* () {
    const entry = yield* readConversionEntry(client, input.draft, input.entryId);
    const entries = yield* readDraftEntries(client, input.draft);
    const summary = draftAdditions(entries).find(candidate => candidate.entryId === input.entryId);
    if (entry.draftId !== input.draft || entry.entryId !== input.entryId || entry.revision !== revision
      || !summary || summary.type !== entry.entry.type) return yield* Effect.fail(failed('The entry changed while reading its conversion plan'));
    if (entry.entry.type === input.targetType) {
      return yield* Effect.fail(failed('Only Worldbook and Character entries can convert to the other representation'));
    }
    const expectedEntry = context.subject.provision.prepareConversion(entry.entry, input.targetType);
    return { entry, entries, label: summary.label, expectedEntry };
  }));
  const beforePath = yield* awaitPort(context.artifacts.writeJson('before-entry.json', before));
  const report = { target: input.target, draftId: input.draft, entryId: input.entryId, expectedRevision: revision,
    label: before.label, beforeType: before.entry.entry.type, targetType: input.targetType,
    contentDigest: contentDigest(before.entry.entry.content), beforePath };
  if (!input.apply) {
    context.steps.skip('convert-entry', 'Plan only: rerun with --apply to convert this exact entry');
    return { status: 'passed', artifactPath: beforePath, data: { ...report, applied: false } };
  }
  const saved = yield* step(context, 'convert-entry', convertDraftEntry(client, {
    draftId: input.draft, entryId: input.entryId, expectedRevision: revision, targetType: input.targetType,
  }));
  const after = yield* step(context, 'verify-conversion', Effect.gen(function* () {
    const entry = yield* readConversionEntry(client, input.draft, input.entryId);
    if (!saved.changed || saved.revision !== revision + 1 || entry.revision !== saved.revision
      || entry.draftId !== input.draft || entry.entryId !== input.entryId
      || entry.contentVersion !== before.entry.contentVersion
      || contentDigest(entry.entry) !== contentDigest(before.expectedEntry)) {
      return yield* Effect.fail(failed('The converted entry did not read back with the expected identity and content'));
    }
    return { entry };
  }));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('conversion.json', { before, saved, after }));
  return { status: 'passed', artifactPath, data: {
    ...report, applied: true, ...saved,
    contentPreserved: contentDigest(after.entry.entry.content) === report.contentDigest,
  } };
}));
