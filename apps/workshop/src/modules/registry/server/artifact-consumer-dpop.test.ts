import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  createDpopProofReplayKey,
} from '@daoyuan/auth/server/dpop-consumer';
import { describe, expect, it, vi } from 'vitest';

import {
  createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort,
} from './artifact-consumer-dpop';
import {
  ARTIFACT_PATH, ENVIRONMENT, MemoryReplayPort, NOW, SUBJECT, createRequest,
} from '../../../../tooling/testing/artifact-dpop-fixture';

describe('Workshop artifact DPoP composition', () => {
  const publishedReadPaths = [
    ARTIFACT_PATH,
    '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/entries/character/preview',
    '/workshop/api/registry/opening-directory',
  ];

  it.each(publishedReadPaths.flatMap(path => (['GET', 'HEAD'] as const).map(method => ({ path, method }))))(
    'accepts the shared policy once for $method $path and rejects replay/method drift',
    async ({ path, method }) => {
      const replay = new MemoryReplayPort();
      const verifier = createArtifactConsumerDpopVerifier({
        environment: ENVIRONMENT,
        replay,
        clock: { now: () => NOW },
      });
      const request = await createRequest({ path, method });
      const resource = { method, canonicalPath: path };

      await expect(verifier(await createRequest({ path, method, proofPath: `${path}/other` }), resource))
        .resolves.toEqual({ kind: 'unauthenticated' });

      await expect(verifier(await createRequest({ path, method, proofMethod: method === 'GET' ? 'HEAD' : 'GET' }), resource))
        .resolves.toEqual({ kind: 'unauthenticated' });
      await expect(verifier(await createRequest({ path, method, policy: WIKI_APPLAUSE_CONSUMER_POLICY }), resource))
        .resolves.toEqual({ kind: 'unauthenticated' });

      await expect(verifier(request, resource)).resolves.toEqual({
        kind: 'authenticated',
        subject: SUBJECT,
      });
      expect(replay.claims).toEqual([expect.objectContaining({
        policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
        proofId: 'p'.repeat(22),
        ttlSeconds: 71,
      })]);
      await expect(verifier(request, resource)).resolves.toEqual({
        kind: 'unauthenticated',
      });
    },
  );

  it.each([
    ['applause token', { policy: WIKI_APPLAUSE_CONSUMER_POLICY }],
    ['method drift', { method: 'HEAD', proofMethod: 'GET' }],
    ['resource drift', { proofPath: `${ARTIFACT_PATH}/other` }],
  ] as const)('rejects %s before artifact authority', async (_label, overrides) => {
    const verifier = createArtifactConsumerDpopVerifier({
      environment: ENVIRONMENT,
      replay: new MemoryReplayPort(),
      clock: { now: () => NOW },
    });
    const request = await createRequest(overrides);

    await expect(verifier(request, {
      method: request.method as 'GET' | 'HEAD',
      canonicalPath: ARTIFACT_PATH,
    })).resolves.toEqual({ kind: 'unauthenticated' });
  });

  it('fails closed when the shared Auth origin is unavailable', () => {
    expect(() => createArtifactConsumerDpopVerifier({
      environment: {
        ...ENVIRONMENT,
        DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example/',
      },
      replay: new MemoryReplayPort(),
    })).toThrow('Artifact DPoP runtime is unavailable');
  });
});

describe('Workshop artifact DPoP replay port', () => {
  const claim = Object.freeze({
    policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
    jkt: 'j'.repeat(43),
    proofId: 'p'.repeat(22),
    ttlSeconds: 71,
  });

  it('uses the shared replay key and decodes the atomic Redis result', async () => {
    const setIfAbsent = vi.fn()
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(null);
    const replay = createArtifactDpopReplayPort({
      environment: 'preview',
      store: { setIfAbsent },
    });

    await expect(replay.claimProof(claim)).resolves.toBe(true);
    await expect(replay.claimProof(claim)).resolves.toBe(false);
    expect(setIfAbsent).toHaveBeenNthCalledWith(
      1,
      createDpopProofReplayKey('preview', claim),
      '1',
      71,
    );
  });

  it('fails closed on malformed Redis output or an invalid TTL', async () => {
    const replay = createArtifactDpopReplayPort({
      environment: 'preview',
      store: { setIfAbsent: vi.fn().mockResolvedValue('unexpected') },
    });

    await expect(replay.claimProof(claim)).rejects.toThrow();
    await expect(replay.claimProof({ ...claim, ttlSeconds: 301 }))
      .rejects.toThrow('Artifact DPoP replay claim is invalid');
  });

  it('bounds a stalled replay claim by the shared Redis deadline', async () => {
    vi.useFakeTimers();
    try {
      const replay = createArtifactDpopReplayPort({
        environment: 'preview',
        store: { setIfAbsent: () => new Promise(() => undefined) },
      });
      const pending = replay.claimProof(claim);
      let settled = false;
      void pending.finally(() => { settled = true; }).catch(() => undefined);

      await vi.advanceTimersByTimeAsync(9_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).rejects.toThrow('Artifact Redis operation timed out');
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
