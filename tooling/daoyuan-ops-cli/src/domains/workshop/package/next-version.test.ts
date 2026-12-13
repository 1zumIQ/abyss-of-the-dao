import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import nextVersion from './next-version';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageRecordId = '01890d57-02d8-7cc1-98a1-000000000001';
const clientRequestId = '01890d57-02d8-7cc1-98a1-000000000002';
const draftId = '01890d57-02d8-7cc1-98a1-000000000003';
const baseReleaseId = '01890d57-02d8-7cc1-98a1-000000000004';
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };

afterEach(() => vi.unstubAllGlobals());

describe('Workshop next-version CLI operation', () => {
  it('plans without writes and reuses the caller request ID before reading back the created draft', async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
      const path = new URL(raw).pathname;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null;
      calls.push({ method, path, body });
      if (path.endsWith('/next-version')) {
        return Response.json({ schemaVersion: 1, data: {
          packageRecordId, packageId: 'mod:test.package', workItemId: clientRequestId,
          draftId, revision: 0, baseReleaseId, baseVersion: '1.2.3',
        } }, { status: 201 });
      }
      if (path.endsWith('/editor')) {
        return Response.json({ schemaVersion: 1, data: {
          package: { packageRecordId, packageId: 'mod:test.package', slug: 'test_package' },
          stage: 'draft', draft: { draftId, revision: 3, frozen: false },
          validation: null, submission: null, publication: null, permissions: { canEdit: true },
        } });
      }
      throw new Error(`Unexpected ${method} ${path}`);
    }));

    const { context } = await createTestCapabilityContext({}, { environment });
    const input = { target: 'preview' as const, packageRecordId, clientRequestId, apply: false };
    const plan = await runPromise(nextVersion.run(input, context));
    expect(plan.data).toMatchObject({ applied: false, clientRequestId, packageRecordId });
    expect(calls.filter(({ method }) => method !== 'GET')).toEqual([]);

    const applied = await runPromise(nextVersion.run({ ...input, apply: true }, context));
    expect(calls.find(({ method }) => method === 'POST')).toMatchObject({
      path: `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      body: { schemaVersion: 1, data: { clientRequestId } },
    });
    expect(applied.data).toMatchObject({
      applied: true, clientRequestId, baseReleaseId, baseVersion: '1.2.3', draftId, revision: 3,
      editorUrl: `https://preview.example.com/workshop/drafts/${draftId}`,
    });
  });
});
