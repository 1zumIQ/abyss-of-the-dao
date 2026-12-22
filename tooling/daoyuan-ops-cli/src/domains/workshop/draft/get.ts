import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { contentDigest } from '../../creator/artifact';
import {
  readDraftDiff, readDraftEditor, readDraftEntries, readDraftEntry, readDraftSection,
  readDraftValidationFindings, readScriptReview, type DraftValidationFinding,
} from '../client';
import { workshopDraftGetContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeDraft, describeRun, requireRevision } from '../stages';
import { step } from '../../../kernel/step';

export default defineOperation(workshopDraftGetContract, Effect.fn('ops-cli.workshop.draft.get')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const editor = yield* step(context, 'read-draft', readDraftEditor(client, input.draft));
  const entries = yield* step(context, 'read-entries', readDraftEntries(client, input.draft));
  const entry = input.entryId === undefined ? null
    : (yield* step(context, 'read-entry', readDraftEntry(client, input.draft, input.entryId!)));
  const entryPath = entry === null ? undefined : (yield* awaitPort(context.artifacts.writeJson('entry.json', entry)));
  const section = input.section === undefined ? null
    : (yield* step(context, 'read-section', readDraftSection(client, input.draft, input.section!)));
  const sectionPath = section === null ? undefined : (yield* awaitPort(context.artifacts.writeJson('section.json',
    Object.fromEntries(Object.entries(section).filter(([key]) => key !== 'draftId' && key !== 'revision')))));
  const diff = !input.diff ? null : (yield* step(context, 'read-diff', Effect.gen(function* () {
    const current = yield* readDraftDiff(client, input.draft);
    if (current.data.draftId !== input.draft) return yield* Effect.fail(failed('The diff identifies a different draft'));
    requireRevision(editor, current.data.revision, input.target);
    return current;
  })));
  const diffPath = diff === null ? undefined : (yield* awaitPort(context.artifacts.writeJson('diff.json', diff)));
  const validationFindings = !input.validationFindings ? null : (yield* step(context, 'read-validation-findings', Effect.gen(function* () {
    const run = editor.validation;
    if (editor.draft.draftId !== input.draft || run?.status !== 'completed') {
      return yield* Effect.fail(failed('The requested draft has no completed validation findings'));
    }
    requireRevision(editor, run.revision, input.target);
    const findings: DraftValidationFinding[] = [];
    const pageReads: { offset: number; count: number; total: number; nextOffset: number | null }[] = [];
    let offset = 0;
    let total: number | null = null;
    for (;;) {
      const page = yield* readDraftValidationFindings(client, input.draft, offset);
      if (page.validationRunId !== run.validationRunId) return yield* Effect.fail(failed('The findings identify a different validation run'));
      total ??= page.total;
      findings.push(...page.findings);
      const nextOffset = findings.length < total ? findings.length : null;
      if (page.total !== total || findings.length > total || page.nextOffset !== nextOffset
        || (nextOffset !== null && nextOffset <= offset)) {
        return yield* Effect.fail(failed('The validation findings pagination is incomplete or inconsistent'));
      }
      pageReads.push({ offset, count: page.findings.length, total: page.total, nextOffset: page.nextOffset });
      if (nextOffset === null) break;
      offset = nextOffset;
    }
    const current = yield* readDraftEditor(client, input.draft);
    requireRevision(current, editor.draft.revision, input.target);
    if (current.draft.draftId !== input.draft || current.validation?.validationRunId !== run.validationRunId
      || current.validation.revision !== run.revision || current.validation.status !== 'completed'
      || current.validation.rulesetVersion !== run.rulesetVersion) {
      return yield* Effect.fail(failed('The draft validation changed while reading findings'));
    }
    return {
      target: input.target, draftId: input.draft, revision: editor.draft.revision,
      validationRunId: run.validationRunId, validation: describeRun(current.validation),
      pages: pageReads.length, count: findings.length, total,
      nextOffset: null, complete: true, truncated: false, pageReads, findings,
    };
  })));
  const validationFindingsPath = validationFindings === null ? undefined
    : (yield* awaitPort(context.artifacts.writeJson('validation-findings.json', validationFindings)));
  const artifactPath = sectionPath ?? entryPath ?? diffPath ?? validationFindingsPath;
  const scriptReview = input.scriptReview && editor.submission !== null
    ? (yield* step(context, 'read-script-review', readScriptReview(client, editor.submission!.submissionId)))
    : null;
  return {
    status: 'passed',
    ...(artifactPath === undefined ? {} : { artifactPath }),
    data: {
      target: input.target, ...describeDraft(editor), entries, scriptReview,
      ...(section === null ? {} : { section, sectionPath }),
      ...(entryPath === undefined ? {} : { entryPath }),
      ...(diff === null ? {} : { diffPath, diff: {
        schemaVersion: diff.schemaVersion, draftId: diff.data.draftId, revision: diff.data.revision,
        summary: diff.data.diff.summary, sections: diff.data.diff.sections,
      } }),
      ...(validationFindings === null ? {} : { validationFindingsPath, validationFindings: {
        validationRunId: validationFindings.validationRunId, revision: validationFindings.revision,
        isStale: validationFindings.validation.isStale,
        pages: validationFindings.pages, count: validationFindings.count, total: validationFindings.total,
        nextOffset: validationFindings.nextOffset, complete: validationFindings.complete, truncated: validationFindings.truncated,
      } }),
      entry: entry === null ? null : {
        entryId: entry.entryId, revision: entry.revision, type: entry.entry.type,
        contentVersion: entry.contentVersion, contentDigest: contentDigest(entry.entry.content),
      },
    },
  };
}));
