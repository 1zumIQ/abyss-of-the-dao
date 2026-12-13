import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { readDraftDiff, readDraftEditor, resetDraft } from '../client';
import { workshopDraftResetContract } from '../contract';
import { operatorClient, requireRevision } from '../stages';
import { step } from '../../../kernel/step';

export default defineOperation(workshopDraftResetContract, Effect.fn('ops-cli.workshop.draft.reset')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  const editor = yield* step(context, 'read-draft', Effect.gen(function* () {
    const current = yield* readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    if (current.draft.draftId !== input.draft || current.package.packageRecordId !== input.packageRecordId
      || current.stage !== 'draft' || current.draft.frozen || !current.permissions.canEdit) {
      return yield* Effect.fail(failed('The exact draft is not mutable by this operator'));
    }
    if (current.baseRelease?.releaseId !== input.expectedReleaseId || current.latestRelease?.releaseId !== input.expectedReleaseId) {
      return yield* Effect.fail(failed('The reviewed release is no longer the draft baseline and current published release'));
    }
    return current;
  }));
  const before = yield* step(context, 'read-diff', Effect.gen(function* () {
    const response = yield* readDraftDiff(client, input.draft);
    if (response.data.draftId !== input.draft || response.data.revision !== revision) return yield* Effect.fail(failed('The draft changed while reading its reset plan'));
    if (response.data.diff.isInitialRelease || response.data.diff.baselinePackage?.id !== editor.package.packageId
      || response.data.diff.baselinePackage.version !== editor.baseRelease!.version) {
      return yield* Effect.fail(failed('The reset diff does not identify the reviewed release baseline'));
    }
    return response;
  }));
  const beforeDiffPath = yield* awaitPort(context.artifacts.writeJson('before-diff.json', before));
  const report = { target: input.target, draftId: input.draft, packageRecordId: input.packageRecordId,
    expectedRevision: revision, expectedReleaseId: input.expectedReleaseId, beforeDiffPath,
    discardedChanges: before.data.diff.summary, sections: before.data.diff.sections };
  if (!input.apply) {
    context.steps.skip('reset-draft', 'Plan only: rerun with --apply to discard these draft changes');
    return { status: 'passed', artifactPath: beforeDiffPath, data: { ...report, applied: false } };
  }
  const saved = yield* step(context, 'reset-draft', resetDraft(client, {
    draftId: input.draft, packageRecordId: input.packageRecordId,
    expectedReleaseId: input.expectedReleaseId, expectedRevision: revision,
  }));
  const after = yield* step(context, 'verify-reset', Effect.gen(function* () {
    const response = yield* readDraftDiff(client, input.draft);
    const diff = response.data.diff;
    if (saved.draftId !== input.draft || saved.packageRecordId !== input.packageRecordId || saved.releaseId !== input.expectedReleaseId
      || saved.revision !== revision + (saved.changed ? 1 : 0)
      || response.data.draftId !== input.draft || response.data.revision !== saved.revision
      || diff.isInitialRelease || diff.baselinePackage?.id !== editor.package.packageId
      || diff.baselinePackage.version !== editor.baseRelease!.version
      || Object.values(diff.summary).some(count => count !== 0)
      || Object.values(diff.sections).some(section => section.truncated)) {
      return yield* Effect.fail(failed('The reset did not read back as the exact reviewed release'));
    }
    return response;
  }));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('reset.json', { before, saved, after }));
  return { status: 'passed', artifactPath, data: { ...report, applied: true, ...saved, contentMatchesBaseline: true } };
}));
