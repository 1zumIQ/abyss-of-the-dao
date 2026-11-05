import { defineOperation } from '../../../kernel/operation';
import { readRegexArtifact } from '../artifact';
import { creatorDraftUpdateContract } from '../contract';
import { compareEntry, operatorClient, saveEntry } from '../../workshop/stages';
import { readDraftEntry } from '../../workshop/client';

export default defineOperation(creatorDraftUpdateContract, async (input, context) => {
  const artifact = await context.steps.run('read-artifact', () => readRegexArtifact(context.repositoryRoot, input.artifact));
  const client = await operatorClient(input.target, context);
  const address = { draftId: input.draft, entryId: input.entryId };
  const comparison = await context.steps.run('read-entry', async () => (
    compareEntry(await readDraftEntry(client, address.draftId, address.entryId), artifact)
  ));
  const report = { target: input.target, ...address, artifact: artifact.path, localDigest: artifact.digest };
  if (comparison.matches) {
    context.steps.skip('save-entry', 'The saved entry already equals the artifact');
    return { status: 'passed', data: { ...report, applied: false, revision: comparison.revision, matches: true } };
  }
  if (!input.apply) {
    context.steps.skip('save-entry', 'Plan only: rerun with --apply to save the artifact');
    return { status: 'passed', data: { ...report, applied: false, revision: comparison.revision, matches: false, savedDigest: comparison.savedDigest } };
  }
  const saved = await context.steps.run('save-entry', () => saveEntry(client, address, comparison.revision, artifact));
  return {
    status: 'passed',
    data: { ...report, applied: true, previousRevision: comparison.revision, revision: saved.revision, matches: true, savedDigest: saved.savedDigest },
  };
});
