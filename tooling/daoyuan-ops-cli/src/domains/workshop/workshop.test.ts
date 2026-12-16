import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import packageCreate from './package/create';
import draftGet from './draft/get';
import entryImport from './draft/entry/import';
import draftSubmit from './draft/submit';
import { runPromise } from '@daoyuan/effect-kit/run';

const draft = '01890d57-02d8-7cc1-98a1-000000000001';
const submission = '01890d57-02d8-7cc1-98a1-000000000002';
const upload = '01890d57-02d8-7cc1-98a1-000000000003';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-000000000004';
const replacementId = 'entry_01890d57-02d8-7cc1-98a1-000000000005';
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const content = 'console.log("native");';
const editor = (revision = 0) => ({
  package: { packageRecordId: draft, packageId: 'mod:test.native', slug: 'native' },
  stage: 'draft', draft: { draftId: draft, revision, frozen: false },
  validation: null, submission: null, publication: null, permissions: { canEdit: true },
});
const summary = { entryId, type: 'script', label: 'Native', localId: null };
const preview = {
  canImport: true, format: 'script-single', counts: { total: 1, script: 1 }, issues: [],
  commandVersion: 3, contentVersion: 3, entries: [],
  resources: [{ resourceKind: 'script' as const, nativeJson: JSON.stringify({ type: 'script', content, enabled: false }) }],
};
const provision: WorkshopAuthoringProvision = { prepareImport: () => preview, prepareUpdate: () => ({}), prepareConversion: entry => entry };

function server() {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const state = { revision: 0, refuseImport: false, replacement: false };
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const path = new URL(raw).pathname;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ method, path, body });
    const answer = (data: unknown, status = 200, schemaVersion = 1) => Response.json({ schemaVersion, data }, { status });
    if (path.endsWith('/editor')) return answer(editor(state.revision));
    if (path.endsWith('/relations')) return answer({
      draftId: draft, revision: state.revision,
      dependencies: { 'dlc:daoyuan.workshop_character_pool': '^5.5.0', 'mod:test.required': '^1.0.0' },
      conflicts: { 'mod:test.conflict': '*' },
    });
    if (path.endsWith('/source')) return answer({
      draftId: draft, revision: state.revision, entryId, contentVersion: 3,
      entry: { type: 'script', content: { content: 'fetch("https://example.com/?text=native");', enabled: false } },
    });
    if (path.endsWith('/entries') && state.replacement) return answer({ draftId: draft, revision: state.revision, contentVersion: 4, entries: [
      { ...summary, operation: 'add', order: 0 },
      { entryId: replacementId, type: 'regex', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.slot' }, order: 1 },
    ] }, 200, 3);
    if (path.endsWith('/entries')) return answer({ draftId: draft, revision: state.revision, entries: state.revision > 0 ? [summary] : [] }, 200, 2);
    if (path.endsWith('/authoring/mods')) return answer({ packageRecordId: draft, packageId: 'mod:test.native', draftId: draft, revision: 0 }, 201);
    if (path.endsWith('/entry-content/upload-intents')) return answer({ uploadIntentId: upload, status: 'reserved', uploadDeadlineAt: '2026-11-04T22:00:00Z', maximumSizeInBytes: 1_000_000, mediaType: 'application/json' }, 201);
    if (path.endsWith('/content')) return answer({ uploadIntentId: upload, status: 'ready', resourceKind: 'script', blobId: `sha256:${'a'.repeat(64)}`, byteLength: 100, reused: false, seed: { name: 'Native', enabled: false, localId: null } });
    if (path.endsWith('/cancel')) return answer({});
    if (path.endsWith('/entries/import')) {
      if (state.refuseImport) return Response.json({ error: 'conflict' }, { status: 409 });
      state.revision += 1;
      return answer({ revision: state.revision, changed: true });
    }
    if (path.endsWith('/submissions')) return answer({
      outcome: 'submitted', submission: { submissionId: submission, version: '1.0.0', changed: true },
      validation: { purpose: 'submission_evidence', validationRunId: draft, revision: state.revision, rulesetVersion: 'test', isStale: false, canSubmit: false, status: 'completed', summary: { gate: 'passed', errorCount: 0, warningCount: 0, infoCount: 0 } },
    }, 201);
    throw new Error(`Unexpected ${method} ${path}`);
  }));
  return { calls, state, mutations: () => calls.filter(({ method }) => method !== 'GET') };
}

async function importContext() {
  const test = await createTestCapabilityContext({ provision }, { environment });
  await writeFile(join(test.context.repositoryRoot, 'native.json'), JSON.stringify({ type: 'script', content }));
  return test;
}

afterEach(() => vi.unstubAllGlobals());

describe('Workshop CLI operations', () => {
  it('plans creation without writes and sends a caller-owned replay ID when applied', async () => {
    const remote = server();
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, type: 'mod' as const, slug: 'native', displayName: 'Native', clientRequestId: draft, apply: false };
    await runPromise(packageCreate.run(input, context));
    expect(remote.mutations()).toEqual([]);
    const result = await runPromise(packageCreate.run({ ...input, apply: true }, context));
    expect(remote.mutations()[0]?.body).toMatchObject({ data: { clientRequestId: draft, slug: 'native' } });
    expect(result.data).toMatchObject({ applied: true, draftId: draft, editorUrl: `https://preview.example.com/workshop/drafts/${draft}` });
  });

  it('previews without writes, then imports a disabled script resource in one revision', async () => {
    const remote = server();
    const { context } = await importContext();
    const input = { target: 'preview' as const, draft, expectedRevision: '0', file: 'native.json', apply: false };
    await runPromise(entryImport.run(input, context));
    expect(remote.mutations()).toEqual([]);
    const saved = await runPromise(entryImport.run({ ...input, apply: true }, context));
    expect(remote.mutations().find(({ path }) => path.endsWith('/content'))?.body).toMatchObject({ content, enabled: false });
    expect(remote.mutations().find(({ path }) => path.endsWith('/entries/import'))?.body).toMatchObject({
      schemaVersion: 3, data: { expectedRevision: 0, mode: 'append', entries: [], resourceAttachments: [{ uploadIntentId: upload, enabled: false }] },
    });
    expect(saved.data).toMatchObject({ revision: 1, entries: [summary] });
    const read = await runPromise(draftGet.run({ target: 'preview', draft, scriptReview: false, diff: false, validationFindings: false }, context));
    expect(read.data).toMatchObject({ entries: [summary] });
    const writesBeforeRetry = remote.mutations();
    await expect(runPromise(entryImport.run({ ...input, apply: true }, context))).rejects.toThrow('at revision 1');
    expect(remote.mutations()).toEqual(writesBeforeRetry);
  });

  it('checks imported local IDs only against additions when the draft also replaces entries', async () => {
    const remote = server();
    remote.state.replacement = true;
    const prepareImport = vi.fn(() => preview);
    const { context } = await createTestCapabilityContext({ provision: { ...provision, prepareImport } }, { environment });
    await writeFile(join(context.repositoryRoot, 'native.json'), JSON.stringify({ type: 'script', content }));
    await runPromise(entryImport.run({ target: 'preview', draft, expectedRevision: '0', file: 'native.json', apply: false }, context));
    expect(prepareImport).toHaveBeenCalledWith(expect.objectContaining({ existingEntries: [expect.objectContaining(summary)] }));
    expect(remote.mutations()).toEqual([]);
  });

  it('cancels prepared resources when the atomic draft import fails', async () => {
    const remote = server();
    remote.state.refuseImport = true;
    const { context } = await importContext();
    await expect(runPromise(entryImport.run({ target: 'preview', draft, expectedRevision: '0', file: 'native.json', apply: true }, context))).rejects.toThrow('HTTP 409');
    expect(remote.mutations()).toContainEqual(expect.objectContaining({
      method: 'POST', path: `/workshop/api/assets/upload-intents/${upload}/cancel`,
    }));
  });

  it('keeps exact native source in its artifact and reports compact entry identity', async () => {
    server();
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(draftGet.run({ target: 'preview', draft, entryId, scriptReview: false, diff: false, validationFindings: false }, context));
    const artifact = JSON.parse(await readFile(join(context.repositoryRoot, result.artifactPath!), 'utf8'));
    expect(artifact.entry.content.content).toBe('fetch("https://example.com/?text=native");');
    expect((result.data as { entry: object }).entry).not.toHaveProperty('content');
  });

  it('exports an editable relations section without losing unrelated dependencies or conflicts', async () => {
    server();
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(draftGet.run({ target: 'preview', draft, section: 'relations', scriptReview: false, diff: false, validationFindings: false }, context));
    const value = JSON.parse(await readFile(join(context.repositoryRoot, result.artifactPath!), 'utf8'));
    expect(value).toEqual({
      dependencies: { 'dlc:daoyuan.workshop_character_pool': '^5.5.0', 'mod:test.required': '^1.0.0' },
      conflicts: { 'mod:test.conflict': '*' },
    });
    expect(result.data).toMatchObject({ section: { draftId: draft, revision: 0 } });
  });

  it('submits only the chosen revision and returns its retained review page', async () => {
    const remote = server();
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, draft, expectedRevision: '0', apply: false };
    await runPromise(draftSubmit.run(input, context));
    expect(remote.mutations()).toEqual([]);
    const result = await runPromise(draftSubmit.run({ ...input, apply: true }, context));
    expect(result.data).toMatchObject({ submissionId: submission, reviewUrl: `https://preview.example.com/workshop/review/submissions/${submission}` });
    remote.state.revision = 1;
    await expect(runPromise(draftSubmit.run({ ...input, apply: true }, context))).rejects.toThrow('at revision 1');
    expect(remote.mutations()).toHaveLength(1);
  });
});
