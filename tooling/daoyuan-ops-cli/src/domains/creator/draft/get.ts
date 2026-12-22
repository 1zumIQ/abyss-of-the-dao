import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../artifact';
import { creatorDraftGetContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeDraft } from '../../workshop/stages';
import { draftAdditions, readDraftEditor, readDraftEntries, readDraftEntry } from '../../workshop/client';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(creatorDraftGetContract, Effect.fn('ops-cli.creator.draft.get')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const editor = yield* step(context, 'read-draft', readDraftEditor(client, input.draft));
  // `--entry-id` takes the platform id (`entry_<UUIDv7>`), not the Regex `id`
  // inside the artifact; the list maps each Regex `localId` to its `entryId`.
  const regexEntries = draftAdditions(yield* step(context, 'read-entries', readDraftEntries(client, input.draft)))
    .filter((summary) => summary.type === 'regex')
    .map(({ entryId, localId, label }) => ({ entryId, localId, label }));
  const entryId = input.entryId;
  const entry = entryId === undefined
    ? null
    : (yield* step(context, 'read-entry', readDraftEntry(client, input.draft, entryId)));
  const artifactPath = entry === null ? undefined : (yield* awaitPort(context.artifacts.writeJson('entry.json', entry)));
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
}));
