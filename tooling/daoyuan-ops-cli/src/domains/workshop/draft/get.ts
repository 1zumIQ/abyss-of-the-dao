import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../../creator/artifact';
import { readDraftEditor, readDraftEntries, readDraftEntry, readDraftSection, readScriptReview } from '../client';
import { workshopDraftGetContract } from '../contract';
import { describeDraft, operatorClient } from '../stages';

export default defineOperation(workshopDraftGetContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const editor = await context.steps.run('read-draft', () => readDraftEditor(client, input.draft));
  const entries = await context.steps.run('read-entries', () => readDraftEntries(client, input.draft));
  const entry = input.entryId === undefined ? null
    : await context.steps.run('read-entry', () => readDraftEntry(client, input.draft, input.entryId!));
  const entryPath = entry === null ? undefined : await context.artifacts.writeJson('entry.json', entry);
  const section = input.section === undefined ? null
    : await context.steps.run('read-section', () => readDraftSection(client, input.draft, input.section!));
  const sectionPath = section === null ? undefined : await context.artifacts.writeJson('section.json',
    Object.fromEntries(Object.entries(section).filter(([key]) => key !== 'draftId' && key !== 'revision')));
  const artifactPath = sectionPath ?? entryPath;
  const scriptReview = input.scriptReview && editor.submission !== null
    ? await context.steps.run('read-script-review', () => readScriptReview(client, editor.submission!.submissionId))
    : null;
  return {
    status: 'passed',
    ...(artifactPath === undefined ? {} : { artifactPath }),
    data: {
      target: input.target, ...describeDraft(editor), entries, scriptReview,
      ...(section === null ? {} : { section, sectionPath }),
      ...(entryPath === undefined ? {} : { entryPath }),
      entry: entry === null ? null : {
        entryId: entry.entryId, revision: entry.revision, type: entry.entry.type,
        contentVersion: entry.contentVersion, contentDigest: contentDigest(entry.entry.content),
      },
    },
  };
});
