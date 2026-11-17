import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
} from '@daoyuan/auth/server/dpop-consumer';
import { describe, expect, it } from 'vitest';

import {
  createArtifactConsumerDpopVerifier,
} from './artifact-consumer-dpop';
import {
  ARTIFACT_PATH, ENVIRONMENT, MemoryReplayPort, NOW, SUBJECT, createRequest,
} from '@daoyuan/auth/testing/dpop-consumer-request';

describe('Workshop artifact DPoP composition', () => {
  const publishedReadPaths = [
    ARTIFACT_PATH,
    '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/entries/character/preview',
    '/workshop/api/registry/opening-directory',
  ];

  it.each(publishedReadPaths.flatMap(path => (['GET', 'HEAD'] as const).map(method => ({ path, method }))))(
    'accepts the shared policy once for $method $path and rejects replay',
    async ({ path, method }) => {
      const replay = new MemoryReplayPort();
      const verifier = createArtifactConsumerDpopVerifier({
        environment: ENVIRONMENT,
        replay,
        clock: { now: () => NOW },
      });
      const request = await createRequest({ path, method });
      const resource = { method, canonicalPath: path };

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
    // A configuration failure carries no code; operators read this message.
    expect(() => createArtifactConsumerDpopVerifier({
      environment: {
        ...ENVIRONMENT,
        DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example/',
      },
      replay: new MemoryReplayPort(),
    })).toThrow('Artifact DPoP runtime is unavailable');
  });
});
