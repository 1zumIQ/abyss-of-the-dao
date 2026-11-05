import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { readDraftDiff, readDraftEditor, resetDraft } from '../client';
import { workshopDraftResetContract } from '../contract';
import { operatorClient, requireRevision } from '../stages';

export default defineOperation(workshopDraftResetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const revision = Number(input.expectedRevision);
  const editor = await context.steps.run('read-draft', async () => {
    const current = await readDraftEditor(client, input.draft);
    requireRevision(current, revision, input.target);
    if (current.draft.draftId !== input.draft || current.package.packageRecordId !== input.packageRecordId
      || current.stage !== 'draft' || current.draft.frozen || !current.permissions.canEdit) {
      throw failed('The exact draft is not mutable by this operator');
    }
    if (current.baseRelease?.releaseId !== input.expectedReleaseId || current.latestRelease?.releaseId !== input.expectedReleaseId) {
      throw failed('The reviewed release is no longer the draft baseline and current published release');
    }
    return current;
  });
  const before = await context.steps.run('read-diff', async () => {
    const response = await readDraftDiff(client, input.draft);
    if (response.data.draftId !== input.draft || response.data.revision !== revision) throw failed('The draft changed while reading its reset plan');
    if (response.data.diff.isInitialRelease || response.data.diff.baselinePackage?.id !== editor.package.packageId
      || response.data.diff.baselinePackage.version !== editor.baseRelease!.version) {
      throw failed('The reset diff does not identify the reviewed release baseline');
    }
    return response;
  });
  const beforeDiffPath = await context.artifacts.writeJson('before-diff.json', before);
  const report = { target: input.target, draftId: input.draft, packageRecordId: input.packageRecordId,
    expectedRevision: revision, expectedReleaseId: input.expectedReleaseId, beforeDiffPath,
    discardedChanges: before.data.diff.summary, sections: before.data.diff.sections };
  if (!input.apply) {
    context.steps.skip('reset-draft', 'Plan only: rerun with --apply to discard these draft changes');
    return { status: 'passed', artifactPath: beforeDiffPath, data: { ...report, applied: false } };
  }
  const saved = await context.steps.run('reset-draft', () => resetDraft(client, {
    draftId: input.draft, packageRecordId: input.packageRecordId,
    expectedReleaseId: input.expectedReleaseId, expectedRevision: revision,
  }));
  const after = await context.steps.run('verify-reset', async () => {
    const response = await readDraftDiff(client, input.draft);
    const diff = response.data.diff;
    if (saved.draftId !== input.draft || saved.packageRecordId !== input.packageRecordId || saved.releaseId !== input.expectedReleaseId
      || saved.revision !== revision + (saved.changed ? 1 : 0)
      || response.data.draftId !== input.draft || response.data.revision !== saved.revision
      || diff.isInitialRelease || diff.baselinePackage?.id !== editor.package.packageId
      || diff.baselinePackage.version !== editor.baseRelease!.version
      || Object.values(diff.summary).some(count => count !== 0)
      || Object.values(diff.sections).some(section => section.truncated)) {
      throw failed('The reset did not read back as the exact reviewed release');
    }
    return response;
  });
  const artifactPath = await context.artifacts.writeJson('reset.json', { before, saved, after });
  return { status: 'passed', artifactPath, data: { ...report, applied: true, ...saved, contentMatchesBaseline: true } };
});
