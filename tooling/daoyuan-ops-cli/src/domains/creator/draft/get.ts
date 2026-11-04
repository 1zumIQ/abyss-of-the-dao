import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../artifact';
import { creatorDraftGetContract } from '../contract';
import { describeDraft, operatorClient } from '../stages';
import { readDraftEditor, readDraftEntry } from '../workshop';

export default defineOperation(creatorDraftGetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', () => readDraftEditor(client, input.draft));
  const entryId = input.entryId;
  const entry = entryId === undefined
    ? null
    : await context.steps.run('read-entry', () => readDraftEntry(client, input.draft, entryId));
  const artifactPath = entry === null ? undefined : await context.artifacts.writeJson('entry.json', entry);
  return {
    status: 'passed',
    ...(artifactPath === undefined ? {} : { artifactPath }),
    data: {
      target: input.target,
      ...describeDraft(editor),
      entry: entry === null
        ? null
        : { entryId: entry.entryId, revision: entry.revision, type: entry.entry.type, contentDigest: contentDigest(entry.entry.content) },
    },
  };
});
