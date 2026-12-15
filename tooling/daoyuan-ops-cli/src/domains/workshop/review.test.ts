import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import approve from './submission/approve';
import list from './submission/list';
import reject from './submission/reject';
import { runPromise } from '@daoyuan/effect-kit/run';

const id = '01890d57-02d8-7cc1-98a1-000000000002';
const nextId = '01890d57-02d8-7cc1-98a1-000000000003';
const unavailableId = '01890d57-02d8-7cc1-98a1-000000000004';
const queuePath = '/workshop/api/review/submissions';
const submissionPath = `${queuePath}/${id}`;
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const queueSubmission = {
  submissionId: id,
  packageId: `mod:${publisherId}.sample`,
  version: '1.0.0',
  packageType: 'mod',
  displayName: 'Sample',
  submittedAt: '2026-11-04T00:00:00.123456Z',
};
const token = 'review-token-current';
const analysisViewToken = `script_review_view_v1_${'c'.repeat(43)}`;
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };

function remote(options: { token?: string; omitReadbackDecision?: boolean; decision?: Record<string, unknown>; replayStatus?: 200 | 409 } = {}) {
  const mutations: unknown[] = [];
  let decision: Record<string, unknown> | null = options.decision ?? null;
  vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    const path = `${url.pathname}${url.search}`;
    const method = init?.method ?? 'GET';
    if (method === 'GET' && path === submissionPath) return Response.json({ schemaVersion: 4, data: {
      submission: queueSubmission,
      mutationToken: options.token ?? token,
      validation: { rulesetVersion: 'test', summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' }, findingCount: 0 },
      decision: options.omitReadbackDecision ? null : decision,
    } });
    if (method === 'POST' && path === `${submissionPath}/decisions` && typeof init?.body === 'string') {
      const body = JSON.parse(init.body) as { data: { action: string; reason?: string } };
      mutations.push(body);
      if (decision !== null) {
        if (options.replayStatus === 409) return Response.json({
          schemaVersion: 1, data: { code: 'SUBMISSION_ALREADY_DECIDED', message: 'The recorded decision differs from this request' },
        }, { status: 409 });
        return Response.json({ schemaVersion: 2, data: decision });
      }
      const decidedAt = '2026-11-04T00:01:00Z';
      if (body.data.action === 'approve') {
        decision = { outcome: 'approved', decidedAt, releasePublication: { releasePublicationId: id, status: 'pending' } };
      } else if (body.data.action === 'reject') {
        decision = { outcome: 'rejected', decidedAt, reason: body.data.reason };
      } else throw new Error('Unexpected decision action');
      return Response.json({ schemaVersion: 2, data: decision }, { status: 201 });
    }
    throw new Error(`Unexpected ${method} ${path}`);
  });
  return mutations;
}

afterEach(() => vi.unstubAllGlobals());

describe('generic Workshop review commands', () => {
  it('plans without writes, then approves with the reviewed analysis view and verifies by readback', async () => {
    const mutations = remote();
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, analysisViewToken, apply: false };
    const planned = await runPromise(approve.run(input, context));
    expect(planned.data).toMatchObject({ applied: false, releasePublicationId: null });
    expect(mutations).toHaveLength(0);
    const applied = await runPromise(approve.run({ ...input, apply: true }, context));
    expect(mutations).toEqual([{
      schemaVersion: 1, data: { mutationToken: token, action: 'approve', note: null, analysisViewToken },
    }]);
    expect(applied.data).toMatchObject({ applied: true, changed: true, releasePublicationId: id, decision: { outcome: 'approved' } });
  });

  it('refuses a changed mutation token before sending a decision', async () => {
    const mutations = remote({ token: 'new-review-token' });
    const { context } = await createTestCapabilityContext({}, { environment });
    await expect(runPromise(approve.run({ target: 'preview', submissionId: id, mutationToken: token, apply: true }, context)))
      .rejects.toThrow('submission changed since review');
    expect(mutations).toHaveLength(0);
  });

  it('sends the rejection reason and reviewed analysis view in the route contract body', async () => {
    const mutations = remote();
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(reject.run({ target: 'preview', submissionId: id, mutationToken: token, analysisViewToken, reason: 'Needs changes', apply: true }, context));
    expect(mutations).toEqual([{
      schemaVersion: 1, data: { mutationToken: token, action: 'reject', reason: 'Needs changes', feedback: [], analysisViewToken },
    }]);
    expect(result.data).toMatchObject({ decision: { outcome: 'rejected', reason: 'Needs changes' } });
  });

  it.each([
    ['approve', 200], ['approve', 409], ['reject', 200], ['reject', 409],
  ] as const)('honors the server response when replaying %s (HTTP %i)', async (action, replayStatus) => {
    const decision = action === 'approve'
      ? { outcome: 'approved', decidedAt: '2026-11-04T00:01:00Z', note: 'Original review', releasePublication: { releasePublicationId: id, status: 'pending' } }
      : { outcome: 'rejected', decidedAt: '2026-11-04T00:01:00Z', reason: 'Original review', feedback: [] };
    const mutations = remote({ decision, replayStatus });
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, apply: true };
    const review = replayStatus === 200 ? 'Original review' : 'Different review';
    const result = action === 'approve'
      ? runPromise(approve.run({ ...input, note: review }, context))
      : runPromise(reject.run({ ...input, reason: review }, context));
    if (replayStatus === 409) await expect(result).rejects.toThrow('SUBMISSION_ALREADY_DECIDED');
    else expect((await result).data).toMatchObject({ changed: false, decision: { outcome: decision.outcome } });
    expect(mutations).toEqual([{
      schemaVersion: 1, data: { mutationToken: token, action, ...(action === 'approve' ? { note: review } : { reason: review, feedback: [] }) },
    }]);
  });

  it.each(['approve', 'reject'] as const)('fails when %s is not confirmed by the submission readback', async (action) => {
    remote({ omitReadbackDecision: true });
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, apply: true };
    await expect(action === 'approve' ? runPromise(approve.run(input, context)) : runPromise(reject.run({ ...input, reason: 'Needs changes' }, context)))
      .rejects.toThrow('not confirmed by readback');
  });

  it('follows cursors and reports the submission of each desk row and each unavailable row', async () => {
    const nextCursor = { submissionId: id, submittedAt: queueSubmission.submittedAt };
    const unavailableRow = { submissionId: unavailableId, submittedAt: queueSubmission.submittedAt };
    const encodedCursor = Buffer.from(JSON.stringify(nextCursor)).toString('base64url');
    const cursors: (string | null)[] = [];
    vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
      const url = new URL(raw);
      if (url.pathname !== queuePath || init?.method !== 'GET') throw new Error('Unexpected queue request');
      const cursor = url.searchParams.get('cursor');
      cursors.push(cursor);
      const submission = {
        ...queueSubmission, submissionId: cursor === null ? id : nextId, owner: { kind: 'community', publisherId },
      };
      return Response.json({
        schemaVersion: 1,
        data: {
          allowedPackageTypes: ['mod'],
          nextCursor: cursor === null ? nextCursor : null,
          lanes: { waiting: 2, overdue: 0, stale: 0, scripts: 0 },
          items: [{
            submission, publisher: { publisherId, displayName: 'Sample Studio', username: 'sample' },
            baseVersion: null, checks: { warningCount: 0, infoCount: 0, staleReasons: [] },
            contents: { imageCount: 0, scriptCount: 0, regexCount: 0 }, reviewers: [],
          }],
          // The first page is shaped as a Workshop deployed before unavailable rows sends it.
          ...(cursor === null ? {} : { unavailable: [unavailableRow] }),
        },
      });
    });
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(list.run({ target: 'preview', packageType: 'all', limit: '1', all: true }, context));
    expect(cursors).toEqual([null, encodedCursor]);
    expect(result.data).toEqual({
      target: 'preview', packageType: 'all', pages: 2, count: 2, complete: true, nextCursor: null,
      items: [queueSubmission, { ...queueSubmission, submissionId: nextId }],
      unavailable: [unavailableRow],
    });
  });
});
