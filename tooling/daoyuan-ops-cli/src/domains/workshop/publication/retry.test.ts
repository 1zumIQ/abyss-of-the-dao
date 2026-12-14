import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import retry from './retry';
import { runPromise } from '@daoyuan/effect-kit/run';

const publicationId = '01890d57-02d8-7cc1-98a1-000000000001';
const initialAttemptId = '01890d57-02d8-7cc1-98a1-000000000002';
const clientRequestId = '01890d57-02d8-7cc1-98a1-000000000003';
const otherAttemptId = '01890d57-02d8-7cc1-98a1-000000000004';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
const path = `/workshop/api/review/publications/${publicationId}`;
const input = retry.input.parse({ target: 'preview', publicationId, clientRequestId });
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };

function server(corruption?: 'receipt' | 'readback' | 'conflict') {
  const state = { canRetry: true, registered: false };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const requestedPath = new URL(raw).pathname;
    if (requestedPath === path && init?.method === 'GET') {
      return Response.json({ schemaVersion: 1, data: {
        releasePublicationId: publicationId, packageId, version: '1.2.3',
        status: state.registered ? 'pending' : 'failed', releaseId: null,
        attemptCount: state.registered ? 2 : 1, canRetry: state.canRetry,
        attempts: [
          { attemptId: initialAttemptId, reason: 'initial', status: 'failed', failure: {
            code: 'ARTIFACT_UPLOAD_FAILED', classification: 'object_write', retryable: true, safeMessage: 'Upload failed',
          } },
          ...(state.registered ? [{ attemptId: corruption === 'readback' ? otherAttemptId : clientRequestId, reason: 'manual_retry', status: 'pending', failure: null }] : []),
        ],
      } });
    }
    if (requestedPath === `${path}/attempts` && init?.method === 'POST') {
      writes.push({ method: init.method, path: requestedPath, body: JSON.parse(String(init.body)) });
      if (corruption === 'conflict') return Response.json({ schemaVersion: 1, data: {
        code: 'PUBLICATION_NOT_RETRYABLE', message: 'The Workshop publication cannot be retried', outcomeUnknown: false,
      } }, { status: 409 });
      const changed = !state.registered;
      state.registered = true;
      state.canRetry = false;
      return Response.json({ schemaVersion: 1, data: {
        releasePublicationId: publicationId,
        attemptId: corruption === 'receipt' ? otherAttemptId : clientRequestId,
        changed,
      } }, { status: changed ? 201 : 200 });
    }
    throw new Error(`Unexpected request: ${init?.method} ${requestedPath}`);
  }));
  return { state, writes };
}

afterEach(() => vi.unstubAllGlobals());

it('plans without writes and retains the advisory retry hint', async () => {
  const remote = server();
  const { context } = await createTestCapabilityContext({}, { environment });
  const plan = await runPromise(retry.run(input, context));
  expect(plan.data).toMatchObject({ applied: false, canRetry: true, attemptId: clientRequestId, latestAttemptId: initialAttemptId });
  remote.state.canRetry = false;
  const advisoryPlan = await runPromise(retry.run(input, context));
  expect(advisoryPlan.data).toMatchObject({ applied: false, canRetry: false });
  expect(remote.writes).toEqual([]);
});

it('lets the server accept a false-hint retry and replay the exact request ID without another attempt', async () => {
  const remote = server();
  remote.state.canRetry = false;
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(retry.run({ ...input, apply: true }, context));
  const expectedWrites = [{ method: 'POST', path: `${path}/attempts`, body: { schemaVersion: 1, data: { clientRequestId } } }];
  expect(remote.writes).toEqual(expectedWrites);
  expect(result.data).toMatchObject({ applied: true, changed: true, releasePublicationId: publicationId, packageId, version: '1.2.3', attemptId: clientRequestId, attemptStatus: 'pending' });
  const evidence = JSON.parse(await readFile(resolve(context.repositoryRoot, result.artifactPath!), 'utf8'));
  expect(evidence.receipt).toEqual({ releasePublicationId: publicationId, attemptId: clientRequestId, changed: true });
  expect(evidence.after.attempts.at(-1)).toMatchObject({ attemptId: clientRequestId, reason: 'manual_retry', status: 'pending' });
  const replay = await runPromise(retry.run({ ...input, apply: true }, context));
  expect(replay.data).toMatchObject({ applied: true, changed: false, alreadyRegistered: true, canRetry: false, attemptCount: 2 });
  expect(remote.writes).toEqual([...expectedWrites, ...expectedWrites]);
});

it('propagates the owning server state-conflict refusal without reporting a successful retry', async () => {
  server('conflict');
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(retry.run({ ...input, apply: true }, context))).rejects.toThrow('PUBLICATION_NOT_RETRYABLE');
});

it.each([
  { corruption: 'receipt', error: 'receipt identifies a different publication or attempt' },
  { corruption: 'readback', error: 'not confirmed by readback' },
] as const)('refuses a different attempt in the $corruption instead of claiming the exact retry', async ({ corruption, error }) => {
  server(corruption);
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(retry.run({ ...input, apply: true }, context))).rejects.toThrow(error);
});
