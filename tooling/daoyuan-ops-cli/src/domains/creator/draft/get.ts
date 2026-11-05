import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../artifact';
import { creatorDraftGetContract } from '../contract';
import { describeDraft, operatorClient } from '../../workshop/stages';
import { readDraftEditor, readDraftEntries, readDraftEntry } from '../../workshop/client';

export default defineOperation(creatorDraftGetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', () => readDraftEditor(client, input.draft));
  // `--entry-id` takes the platform id (`entry_<UUIDv7>`), not the Regex `id`
  // inside the artifact; the list maps each Regex `localId` to its `entryId`.
  const regexEntries = (await context.steps.run('read-entries', () => readDraftEntries(client, input.draft)))
    .filter((summary) => summary.type === 'regex')
    .map(({ entryId, localId, label }) => ({ entryId, localId, label }));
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
      regexEntries,
      entry: entry === null
        ? null
        : { entryId: entry.entryId, revision: entry.revision, type: entry.entry.type, contentDigest: contentDigest(entry.entry.content) },
    },
  };
});
