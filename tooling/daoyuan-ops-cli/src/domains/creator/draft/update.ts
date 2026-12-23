import { defineOperation } from '../../../kernel/operation';
import { readRegexArtifact } from '../artifact';
import { creatorDraftUpdateContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { compareEntry, saveEntry } from '../../workshop/stages';
import { readDraftEntry } from '../../workshop/client';
import * as Effect from 'effect/Effect';
import { step } from '../../../kernel/step';

export default defineOperation(creatorDraftUpdateContract, Effect.fn('ops-cli.creator.draft.update')(function* (input, context) {
  const artifact = yield* step(context, 'read-artifact', readRegexArtifact(context.repositoryRoot, input.artifact));
  const client = yield* operatorClient(input.target, context);
  const address = { draftId: input.draft, entryId: input.entryId };
  const comparison = yield* step(context, 'read-entry', Effect.gen(function* () {
  return (
    compareEntry((yield* readDraftEntry(client, address.draftId, address.entryId)), artifact)
  );
}));
  const report = { target: input.target, ...address, artifact: artifact.path, localDigest: artifact.digest };
  if (comparison.matches) {
    context.steps.skip('save-entry', 'The saved entry already equals the artifact');
    return { status: 'passed', data: { ...report, applied: false, revision: comparison.revision, matches: true } };
  }
  if (!input.apply) {
    context.steps.skip('save-entry', 'Plan only: rerun with --apply to save the artifact');
    return { status: 'passed', data: { ...report, applied: false, revision: comparison.revision, matches: false, savedDigest: comparison.savedDigest } };
  }
  const saved = yield* step(context, 'save-entry', saveEntry(client, address, comparison.revision, artifact));
  return {
    status: 'passed',
    data: { ...report, applied: true, previousRevision: comparison.revision, revision: saved.revision, matches: true, savedDigest: saved.savedDigest },
  };
}));
