import { describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1, WorkshopAuthoringValidationFindingsPageV1 } from '@daoyuan/editor/authoring/domain';

import { DraftMutationRequestError, WorkshopAuthoringApiError } from '../failures';
import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor, draftTools, type DraftToolsOptions } from './__fixtures__/draft-tools';

type Editor = WorkshopAuthoringEditorReadModelV1;

const firstRun = '01890f00-0000-7000-8000-000000000004';
const laterRun = '01890f00-0000-7000-8000-000000000006';

const submission: Editor['submission'] = {
  submissionId: '01890f00-0000-7000-8000-000000000003', version: '1.0.0', submittedAt: '2026-08-29T00:01:00+08:00',
};
const rejection: Editor['rejection'] = { reason: 'The cover shows the wrong character.', feedback: [] };
const locked = { canEdit: false, canValidate: false, canSubmit: false } as const;

/** An agent on the release page of a draft that the server holds as `server.editor`. */
function agentOn(editor: Editor, api: DraftToolsOptions['api'] = {}) {
  const server = { editor };
  const { draftId, revision } = editor.draft;
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  coordinator.register('release', { revision, value: editor.stage }, {
    load: async () => ({ revision: server.editor.draft.revision, value: server.editor.stage }),
    save: async (_value, current) => ({ revision: current, changed: false }),
  });
  const tools = draftTools({
    coordinator, editor, getStructuralAnchor: () => 'release', api: { getEditorShell: async () => server.editor, ...api },
  });
  const call = (name: string, input: unknown) => tools.find((tool) => tool.name === `daoyuan.workshop.${name}`)!.execute(input);
  return { server, call, inspect: (input: unknown) => call('inspect_draft', input), names: tools.map(({ name }) => name) };
}

describe('paging validation findings', () => {
  /** A server that pages the latest completed run, or has no page while a newer run is pending. */
  function agentPaging() {
    const latest: { run: string | null } = { run: firstRun };
    const { inspect } = agentOn(draftEditor(), {
      getValidationFindings: async (_draftId, offset = 0): Promise<WorkshopAuthoringValidationFindingsPageV1> => {
        if (latest.run === null) throw new WorkshopAuthoringApiError(404, 'NOT_FOUND', 'The draft has no completed report.');
        return { validationRunId: latest.run, findings: [], total: 2, nextOffset: offset === 0 ? 1 : null };
      },
    });
    return { latest, read: (page: object) => inspect({ view: 'validation_findings', ...page }) };
  }

  it('continues a run that is still the latest', async () => {
    const { read } = agentPaging();

    await expect(read({ offset: 1, validationRunId: firstRun }))
      .resolves.toMatchObject({ ok: true, data: { validationRunId: firstRun, nextOffset: null } });
  });

  it.each([
    ['a newer run completed', laterRun],
    ['a newer run is pending', null],
  ])('refuses to continue once %s', async (_change, run) => {
    const { latest, read } = agentPaging();
    latest.run = run;

    await expect(read({ offset: 1, validationRunId: firstRun }))
      .resolves.toMatchObject({ ok: false, error: { code: 'VALIDATION_RUN_CHANGED' } });
  });

  it('names the run of a page read by offset alone', async () => {
    const { latest, read } = agentPaging();
    latest.run = laterRun;

    await expect(read({ offset: 1 })).resolves.toMatchObject({ ok: true, data: { validationRunId: laterRun } });
  });
});

describe('a draft with rejection feedback', () => {
  const base = draftEditor();
  const rejected = draftEditor({
    stage: 'rejected', submission, rejection,
    draft: { ...base.draft, frozen: true },
    permissions: { ...base.permissions, ...locked, canCreateRejectedRevision: true },
  });
  const revised = draftEditor({ rejection, draft: { ...base.draft, revision: 0 } });

  it.each(['editor', 'submission'])('tells the rejected draft from its revision in view=%s', async (view) => {
    await expect(agentOn(rejected).inspect({ view })).resolves.toMatchObject({ ok: true, data: { rejection, rejectedSubmission: 'current' } });
    await expect(agentOn(revised).inspect({ view })).resolves.toMatchObject({ ok: true, data: { rejection, rejectedSubmission: 'earlier' } });
  });

  it('shows who may revise the frozen draft and offers no tool that writes to it', async () => {
    const { inspect, names } = agentOn(rejected);

    await expect(inspect({ view: 'editor' })).resolves.toMatchObject({
      data: { stage: 'rejected', draft: { frozen: true }, permissions: { ...locked, canCreateRejectedRevision: true } },
    });
    expect(names).not.toEqual(expect.arrayContaining([expect.stringMatching(/submit_draft|validate_draft|manage_entries/u)]));
  });

  it('keeps an outdated validation apart from a submission', async () => {
    const validation: Editor['validation'] = {
      purpose: 'draft_gate', validationRunId: firstRun, revision: 0, rulesetVersion: 'rules-v1',
      matchesDraftRevision: false, staleReasons: ['revision_changed'], isStale: true, canSubmit: false,
      status: 'completed', summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
      queuedAt: '2026-08-29T00:00:00+08:00', startedAt: '2026-08-29T00:00:01+08:00', completedAt: '2026-08-29T00:00:02+08:00',
    };

    await expect(agentOn(draftEditor({ validation })).inspect({ view: 'editor' })).resolves.toMatchObject({
      data: { stage: 'draft', submission: null, validation: { isStale: true, staleReasons: ['revision_changed'] } },
    });
  });
});

describe('a submission whose response is lost', () => {
  function agentSubmitting(arrived: boolean) {
    const base = draftEditor();
    const submitDraft = vi.fn(async () => {
      if (arrived) {
        agent.server.editor = draftEditor({
          stage: 'awaiting_review', submission, draft: { ...base.draft, frozen: true }, permissions: { ...base.permissions, ...locked },
        });
      }
      throw new DraftMutationRequestError('The connection was interrupted.', true);
    });
    const agent = agentOn(base, { submitDraft });
    return { ...agent, submitDraft, submit: () => agent.call('submit_draft', { expectedRevision: base.draft.revision }) };
  }

  it.each([
    ['arrived', true],
    ['never arrived', false],
  ])('is reported as unconfirmed when it %s', async (_outcome, arrived) => {
    const { submit } = agentSubmitting(arrived);

    await expect(submit()).resolves.toMatchObject({
      ok: false, error: { code: 'MUTATION_OUTCOME_UNCERTAIN', details: { committed: 'unknown', action: 'reload_draft' } },
    });
  });

  it('shows the receipt on the next read and is not sent twice', async () => {
    const { inspect, submit, submitDraft } = agentSubmitting(true);
    await submit();

    await expect(inspect({ view: 'editor' })).resolves.toMatchObject({ data: { stage: 'awaiting_review', submission } });
    await expect(submit()).resolves.toMatchObject({ ok: false });
    expect(submitDraft).toHaveBeenCalledOnce();
  });
});
