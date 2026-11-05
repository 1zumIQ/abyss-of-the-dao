import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import approve from './submission/approve';
import list from './submission/list';
import reject from './submission/reject';

const id = '01890d57-02d8-7cc1-98a1-000000000002';
const token = 'review-token-current';
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };

function remote(options: { token?: string; omitReadbackDecision?: boolean; decision?: Record<string, unknown>; replayStatus?: 200 | 409 } = {}) {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  let decision: Record<string, unknown> | null = options.decision ?? null;
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    const path = url.pathname;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ method, path: `${path}${url.search}`, body });
    const answer = (data: unknown, status = 200, schemaVersion = 4) => Response.json({ schemaVersion, data }, { status });
    if (method === 'GET' && path === '/workshop/api/review/submissions') {
      const item = { submissionId: id, packageId: 'mod:sample', version: '1.0.0', packageType: 'mod', displayName: 'Sample', submittedAt: '2026-11-04T00:00:00Z' };
      const cursor = url.searchParams.get('cursor');
      if (cursor !== null) {
        expect(Buffer.from(cursor, 'base64url').toString('utf8')).toBe(JSON.stringify({ submissionId: id, submittedAt: item.submittedAt }));
      }
      return answer({ allowedPackageTypes: ['mod'], items: [{ ...item, submissionId: cursor === null ? id : '01890d57-02d8-7cc1-98a1-000000000003' }], nextCursor: cursor === null ? { submittedAt: item.submittedAt, submissionId: id } : null }, 200, 1);
    }
    if (method === 'GET') return answer({
      submission: { submissionId: id, packageId: 'mod:sample', version: '1.0.0', submittedAt: '2026-11-04T00:00:00Z' },
      mutationToken: options.token ?? token,
      validation: { rulesetVersion: 'test', summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' }, findingCount: 0 },
      decision: options.omitReadbackDecision ? null : decision,
    });
    const data = body?.data as Record<string, unknown> | undefined;
    if (method === 'POST' && path.endsWith('/decisions')) {
      if (decision !== null) {
        if (options.replayStatus === 409) return answer({ code: 'SUBMISSION_ALREADY_DECIDED', message: 'The recorded decision differs from this request' }, 409, 1);
        return answer(decision, 200, 2);
      }
      if (data?.action === 'approve') {
        decision = { outcome: 'approved', decidedAt: '2026-11-04T00:01:00Z', releasePublication: { releasePublicationId: id, status: 'pending' } };
        return answer(decision, 201, 2);
      }
      decision = { outcome: 'rejected', decidedAt: '2026-11-04T00:01:00Z', reason: data?.reason };
      return answer(decision, 201, 2);
    }
    throw new Error(`Unexpected ${method} ${path}`);
  }));
  return { mutations: () => calls.filter((call) => call.method !== 'GET') };
}

afterEach(() => vi.unstubAllGlobals());

describe('generic Workshop review commands', () => {
  it('plans an approval without writes, then verifies applied approval by readback', async () => {
    const api = remote();
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, apply: false };
    const planned = await approve.run(input, context);
    expect(planned.data).toMatchObject({ applied: false, releasePublicationId: null });
    expect(api.mutations()).toHaveLength(0);
    const applied = await approve.run({ ...input, apply: true }, context);
    expect(applied.data).toMatchObject({ applied: true, changed: true, releasePublicationId: id, decision: { outcome: 'approved' } });
  });

  it('refuses a changed mutation token before sending a decision', async () => {
    const api = remote({ token: 'new-review-token' });
    const { context } = await createTestCapabilityContext({}, { environment });
    await expect(approve.run({ target: 'preview', submissionId: id, mutationToken: token, apply: true }, context))
      .rejects.toThrow('submission changed since review');
    expect(api.mutations()).toHaveLength(0);
  });

  it('sends the rejection reason and feedback in the route contract body', async () => {
    const api = remote();
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await reject.run({ target: 'preview', submissionId: id, mutationToken: token, reason: 'Needs changes', apply: true }, context);
    expect(api.mutations()[0]?.body).toEqual({
      schemaVersion: 1, data: { mutationToken: token, action: 'reject', reason: 'Needs changes', feedback: [] },
    });
    expect(result.data).toMatchObject({ decision: { outcome: 'rejected', reason: 'Needs changes' } });
  });

  it.each([
    ['approve', 200], ['approve', 409], ['reject', 200], ['reject', 409],
  ] as const)('honors the server response when replaying %s (HTTP %i)', async (action, replayStatus) => {
    const decision = action === 'approve'
      ? { outcome: 'approved', decidedAt: '2026-11-04T00:01:00Z', note: 'Original review', releasePublication: { releasePublicationId: id, status: 'pending' } }
      : { outcome: 'rejected', decidedAt: '2026-11-04T00:01:00Z', reason: 'Original review', feedback: [] };
    remote({ decision, replayStatus });
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, apply: true };
    const review = replayStatus === 200 ? 'Original review' : 'Different review';
    const result = action === 'approve'
      ? approve.run({ ...input, note: review }, context)
      : reject.run({ ...input, reason: review }, context);
    if (replayStatus === 409) await expect(result).rejects.toThrow('SUBMISSION_ALREADY_DECIDED');
    else expect((await result).data).toMatchObject({ changed: false, decision: { outcome: decision.outcome } });
  });

  it.each(['approve', 'reject'] as const)('fails when %s is not confirmed by the submission readback', async (action) => {
    remote({ omitReadbackDecision: true });
    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, submissionId: id, mutationToken: token, apply: true };
    await expect(action === 'approve' ? approve.run(input, context) : reject.run({ ...input, reason: 'Needs changes' }, context))
      .rejects.toThrow('not confirmed by readback');
  });

  it('follows review queue cursors when reading every page', async () => {
    remote();
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await list.run({ target: 'preview', packageType: 'all', limit: '1', all: true }, context);
    expect(result.data).toMatchObject({
      count: 2, complete: true, nextCursor: null,
      items: [{ submissionId: id }, { submissionId: '01890d57-02d8-7cc1-98a1-000000000003' }],
    });
  });
});
