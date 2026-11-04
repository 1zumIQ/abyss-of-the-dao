import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../../creator/artifact';
import { readDraftEditor, readDraftEntries, readDraftEntry, readScriptReview } from '../client';
import { workshopDraftGetContract } from '../contract';
import { describeDraft, operatorClient } from '../stages';

export default defineOperation(workshopDraftGetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', () => readDraftEditor(client, input.draft));
  const entries = await context.steps.run('read-entries', () => readDraftEntries(client, input.draft));
  const entry = input.entryId === undefined ? null
    : await context.steps.run('read-entry', () => readDraftEntry(client, input.draft, input.entryId!));
  const artifactPath = entry === null ? undefined : await context.artifacts.writeJson('entry.json', entry);
  const scriptReview = input.scriptReview && editor.submission !== null
    ? await context.steps.run('read-script-review', () => readScriptReview(client, editor.submission!.submissionId))
    : null;
  return {
    status: 'passed',
    ...(artifactPath === undefined ? {} : { artifactPath }),
    data: {
      target: input.target, ...describeDraft(editor), entries, scriptReview,
      entry: entry === null ? null : {
        entryId: entry.entryId, revision: entry.revision, type: entry.entry.type,
        contentVersion: entry.contentVersion, contentDigest: contentDigest(entry.entry.content),
      },
    },
  };
});
