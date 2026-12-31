import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { projectReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import reset from './reset';
import { runPromise } from '@daoyuan/effect-kit/run';

const draftId = '01890d57-02d8-7cc1-98a1-000000000001';
const releaseId = '01890d57-02d8-7cc1-98a1-000000000002';
const packageRecordId = '01890d57-02d8-7cc1-98a1-000000000003';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const identity = { type: 'mod' as const, id: `mod:${publisherId}.snow`, name: `${publisherId}.snow`, publisherId, displayName: 'Snow', version: '1.0.0' };
const input = reset.input.parse({ target: 'preview', draft: draftId, packageRecordId, expectedReleaseId: releaseId, expectedRevision: '4' });
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
function diff(changed: boolean) {
  return projectReviewDiffDataTransport({
    isInitialRelease: false, baselinePackage: identity, currentPackage: identity,
    packageChanges: changed ? [{ kind: 'changed', pointer: '/summary', before: 'Published', after: 'Draft' }] : [],
    relationChanges: [], entryChanges: [], assetChanges: [], readmeChange: null, styleChanges: [],
    summary: { packageFieldChanges: changed ? 1 : 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 0 },
  });
}
function server() {
  const state = { revision: 4, latestReleaseId: releaseId, corruptReadback: false, canEdit: true };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const path = new URL(raw).pathname;
    const answer = (data: unknown, schemaVersion = 1) => Response.json({ schemaVersion, data });
    if (path.endsWith('/editor')) return answer({
      package: { packageRecordId, packageId: identity.id, slug: 'snow' },
      draft: { draftId, revision: state.revision, frozen: false }, stage: 'draft', permissions: { canEdit: state.canEdit },
      validation: null, publication: null, submission: null,
      baseRelease: { releaseId, version: '1.0.0' }, latestRelease: { releaseId: state.latestReleaseId, version: '1.0.0' },
    });
    if (path.endsWith('/diff')) return answer({ draftId, revision: state.revision, diff: diff(state.revision === 4 || state.corruptReadback) }, 2);
    if (path.endsWith('/reset')) {
      writes.push({ method: init?.method, path, body: JSON.parse(String(init?.body)) });
      state.revision += 1;
      return answer({ draftId, packageRecordId, releaseId, revision: state.revision, changed: true, payloadBytes: 1234 });
    }
    throw new Error(`Unexpected request: ${path}`);
  }));
  return { state, writes };
}
afterEach(() => vi.unstubAllGlobals());

it('plans without writes, applies the exact reset target and retains before/after evidence after zero-diff readback', async () => {
  const remote = server();
  const { context } = await createTestCapabilityContext({}, { environment });
  const plan = await runPromise(reset.run(input, context));
  expect(remote.writes).toEqual([]);
  expect(plan.data).toMatchObject({ applied: false, expectedRevision: 4, expectedReleaseId: releaseId, discardedChanges: { packageFieldChanges: 1 } });
  const result = await runPromise(reset.run({ ...input, apply: true }, context));
  expect(remote.writes).toEqual([{ method: 'POST', path: `/workshop/api/drafts/${draftId}/reset`,
    body: { schemaVersion: 1, data: { packageRecordId, expectedRevision: 4, expectedReleaseId: releaseId } },
  }]);
  expect(result.data).toMatchObject({ applied: true, revision: 5, contentMatchesBaseline: true });
  const evidence = JSON.parse(await readFile(resolve(context.repositoryRoot, result.artifactPath!), 'utf8'));
  expect(evidence.before.data.diff).toEqual(diff(true));
  expect(evidence.after.data.diff).toEqual(diff(false));
});

it('refuses baseline drift and a stale revision before writing, and rejects a nonempty reset readback', async () => {
  const remote = server();
  const { context } = await createTestCapabilityContext({}, { environment });
  remote.state.canEdit = false;
  await expect(runPromise(reset.run({ ...input, apply: true }, context))).rejects.toThrow('not editable');
  remote.state.canEdit = true;
  remote.state.latestReleaseId = draftId;
  await expect(runPromise(reset.run({ ...input, apply: true }, context))).rejects.toThrow('current published release');
  remote.state.latestReleaseId = releaseId;
  await expect(runPromise(reset.run({ ...input, expectedRevision: '3', apply: true }, context))).rejects.toThrow('at revision 4');
  expect(remote.writes).toEqual([]);
  remote.state.corruptReadback = true;
  await expect(runPromise(reset.run({ ...input, apply: true }, context))).rejects.toThrow('did not read back');
});
