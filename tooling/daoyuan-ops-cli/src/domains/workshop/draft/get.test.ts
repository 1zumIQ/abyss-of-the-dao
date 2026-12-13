import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { projectReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import draftGet from './get';
import { runPromise } from '@daoyuan/effect-kit/run';

const draftId = '01890d57-02d8-7cc1-98a1-000000000001';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-000000000002';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const identity = {
  type: 'mod' as const, id: `mod:${publisherId}.snow`, name: `${publisherId}.snow`,
  publisherId, version: '1.0.0', displayName: 'Snow',
};
const diff = projectReviewDiffDataTransport({
  isInitialRelease: false, baselinePackage: identity, currentPackage: { ...identity, version: '1.0.1' },
  packageChanges: [{ kind: 'changed', pointer: '/version', before: '1.0.0', after: '1.0.1' }],
  relationChanges: [],
  entryChanges: [{
    kind: 'changed', entryId, beforeType: 'worldbook', afterType: 'worldbook',
    beforeIndex: 0, afterIndex: 0, moved: false,
    fields: Array.from({ length: 257 }, (_, index) => ({
      kind: 'changed' as const, pointer: `/field${index}`, before: 0, after: 1,
    })),
  }],
  assetChanges: [], readmeChange: null, styleChanges: [],
  summary: { packageFieldChanges: 1, relationChanges: 0, entryChanges: 1, assetChanges: 0, textFileChanges: 0 },
});
const response = { schemaVersion: 2, data: { draftId, revision: 3, diff } };
const input = draftGet.input.parse({ target: 'preview', draft: draftId, diff: true });
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };

function server(diffResponse: unknown = response) {
  const requests: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const path = new URL(raw).pathname;
    requests.push(init?.method ?? 'GET');
    if (path.endsWith('/editor')) return Response.json({ schemaVersion: 1, data: {
      package: { packageRecordId: draftId, packageId: identity.id, slug: 'snow' },
      stage: 'draft', draft: { draftId, revision: 3, frozen: false },
      validation: null, submission: null, publication: null, permissions: { canEdit: true },
    } });
    if (path.endsWith('/entries')) return Response.json({ schemaVersion: 2, data: {
      draftId, revision: 3, entries: [{ entryId, type: 'worldbook', label: 'Snow', localId: null }],
    } });
    if (path.endsWith('/diff')) return Response.json(diffResponse);
    throw new Error(`Unexpected request: ${path}`);
  }));
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

it('reads and retains the full bounded diff envelope, authoritative counts and truncation without writes', async () => {
  const requests = server();
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(draftGet.run(input, context));
  const data = result.data as { diffPath: string; diff: object };
  expect(JSON.parse(await readFile(resolve(context.repositoryRoot, data.diffPath), 'utf8'))).toEqual(response);
  expect(data.diff).toEqual({ schemaVersion: 2, draftId, revision: 3, summary: diff.summary, sections: diff.sections });
  expect(requests.every(method => method === 'GET')).toBe(true);
});

it.each([
  { label: 'unsupported envelope', answer: { ...response, schemaVersion: 1 }, error: 'unrecognized response' },
  { label: 'changed revision', answer: { ...response, data: { ...response.data, revision: 4 } }, error: 'at revision 3' },
  { label: 'different draft', answer: { ...response, data: { ...response.data, draftId: '01890d57-02d8-7cc1-98a1-000000000003' } }, error: 'different draft' },
])('refuses $label instead of reporting a usable diff', async ({ answer, error }) => {
  server(answer);
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(draftGet.run(input, context))).rejects.toThrow(error);
});

const validationRunId = '01890d57-02d8-7cc1-98a1-000000000005';
const replacementRunId = '01890d57-02d8-7cc1-98a1-000000000006';
const findings = Array.from({ length: 101 }, (_, index) => ({
  source: 'validation', ruleId: 'workshop.character.metadata', ruleVersion: '1',
  code: 'missing_metadata', severity: 'error', message: `Missing required metadata ${index}`,
  locator: { area: 'entries', target: { kind: 'entry', entryId }, pointer: '/content/worldbook/comment' },
  relatedLocators: [{ area: 'package', target: { kind: 'package' }, pointer: '/displayName' }],
}));

function validationServer(drift: 'none' | 'page-run' | 'revision' | 'run' | 'stale-revision' | 'pagination' = 'none') {
  let editorReads = 0;
  const requests: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    const path = url.pathname;
    requests.push(init?.method ?? 'GET');
    if (path.endsWith('/editor')) {
      editorReads += 1;
      return Response.json({ schemaVersion: 1, data: {
        package: { packageRecordId: draftId, packageId: identity.id, slug: 'snow' },
        stage: 'draft', draft: { draftId, revision: drift === 'revision' && editorReads > 1 ? 4 : 3, frozen: false },
        validation: {
          validationRunId: drift === 'run' && editorReads > 1 ? replacementRunId : validationRunId,
          purpose: 'draft_gate', status: 'completed', revision: drift === 'stale-revision' ? 2 : 3,
          rulesetVersion: '1', isStale: true, canSubmit: false,
          summary: { errorCount: 101, warningCount: 0, infoCount: 0, gate: 'blocked' },
        },
        submission: null, publication: null, permissions: { canEdit: true },
      } });
    }
    if (path.endsWith('/entries')) return Response.json({ schemaVersion: 2, data: { draftId, revision: 3, entries: [] } });
    if (path.endsWith('/validation-findings')) {
      const offset = Number(url.searchParams.get('offset'));
      return Response.json({ schemaVersion: 1, data: {
        validationRunId: drift === 'page-run' && offset > 0 ? replacementRunId : validationRunId,
        findings: findings.slice(offset, offset + 100), total: findings.length,
        nextOffset: offset === 0 && drift !== 'pagination' ? 100 : null,
      } });
    }
    throw new Error(`Unexpected request: ${path}`);
  }));
  return requests;
}

it('reads every findings page with exact locators, run/revision and freshness evidence using only GETs', async () => {
  const requests = validationServer();
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(draftGet.run(draftGet.input.parse({ target: 'preview', draft: draftId, validationFindings: true }), context));
  const data = result.data as { validationFindingsPath: string; validationFindings: object };
  const artifact = JSON.parse(await readFile(resolve(context.repositoryRoot, data.validationFindingsPath), 'utf8'));
  expect(artifact).toMatchObject({
    draftId, revision: 3, validationRunId, pages: 2, count: 101, total: 101,
    validation: { isStale: true, canSubmit: false }, nextOffset: null, complete: true, truncated: false,
    pageReads: [{ offset: 0, count: 100, total: 101, nextOffset: 100 }, { offset: 100, count: 1, total: 101, nextOffset: null }],
  });
  expect(artifact.findings).toEqual(findings);
  expect(data.validationFindings).toEqual({
    validationRunId, revision: 3, isStale: true, pages: 2, count: 101, total: 101, nextOffset: null, complete: true, truncated: false,
  });
  expect(requests.every(method => method === 'GET')).toBe(true);
});

it.each([
  { drift: 'page-run', error: 'different validation run' },
  { drift: 'revision', error: 'at revision 4' },
  { drift: 'run', error: 'changed while reading findings' },
  { drift: 'stale-revision', error: 'at revision 3' },
  { drift: 'pagination', error: 'pagination is incomplete' },
] as const)('refuses findings with $drift drift instead of claiming current complete evidence', async ({ drift, error }) => {
  validationServer(drift);
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(draftGet.run(draftGet.input.parse({ target: 'preview', draft: draftId, validationFindings: true }), context)))
    .rejects.toThrow(error);
});
