import { describe, expect, it, vi } from 'vitest';

import {
  artifactDownloadCapabilityResponseCodec,
  registryArtifactDownloadApiPath,
} from '@/modules/registry/domain';

import {
  createWorkshopPrivateArtifactClient,
  WorkshopPrivateArtifactReadError,
} from './private-artifact-fetch';

const origin = 'https://workshop.example';
const packageId =
  'mod:pub_v1_0123456789abcdef0123456789abcdef.private_fetch';
const version = '1.2.3';
const signingUrl =
  'https://private-blob.example/artifact.dymod?token=private-secret';
const signingKeyId = 'workshop-signing-key';

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function response(
  bytes: Uint8Array,
  contentType: string,
): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
    },
  });
}

async function fixture() {
  const artifactBytes = new Uint8Array([9, 8, 7, 6]);
  const releaseDocumentBytes = new TextEncoder().encode('release-document');
  const release = {
    packageId,
    version,
    artifact: {
      sha256: await sha256(artifactBytes),
      byteLength: artifactBytes.byteLength,
      mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
    },
    releaseDocumentSha256: await sha256(releaseDocumentBytes),
  };
  const capability = artifactDownloadCapabilityResponseCodec.encode({
    packageId,
    version,
    artifact: release.artifact,
    signingKeyId,
    download: {
      url: signingUrl,
      validUntil: '2026-07-24T12:05:00.000Z',
    },
  });
  const capabilityBytes = new TextEncoder().encode(JSON.stringify(capability));
  return {
    artifactBytes,
    capabilityBytes,
    release,
    releaseDocumentBytes,
  };
}

describe('Workshop private artifact client', () => {
  it('uses the shared capability fetch for the first hop and no credentials for Blob', async () => {
    const data = await fixture();
    const capabilityRequests: Request[] = [];
    const blobRequests: Request[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      blobRequests.push(
        input instanceof Request ? input : new Request(input, init),
      );
      return response(
        data.artifactBytes,
        'application/vnd.daoyuan.dymod+zip',
      );
    });
    const fetchCapability = vi.fn(async (
      input: string | URL,
      init: RequestInit,
    ) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', 'DPoP access-token');
      headers.set('DPoP', 'proof');
      capabilityRequests.push(new Request(input, { ...init, headers }));
      return response(data.capabilityBytes, 'application/json');
    });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    })).resolves.toEqual({
      release: { ...data.release, signingKeyId },
      releaseDocumentBytes: data.releaseDocumentBytes,
      artifactBytes: data.artifactBytes,
    });

    expect(fetchCapability).toHaveBeenCalledOnce();
    expect(capabilityRequests[0]?.url).toBe(
      `${origin}${registryArtifactDownloadApiPath(packageId, version)}`,
    );
    expect(capabilityRequests[0]?.credentials).toBe('include');
    expect(capabilityRequests[0]?.headers.get('Authorization'))
      .toBe('DPoP access-token');
    expect(blobRequests[0]?.url).toBe(signingUrl);
    expect(blobRequests[0]?.credentials).toBe('omit');
    expect(blobRequests[0]?.referrerPolicy).toBe('no-referrer');
    expect(blobRequests[0]?.redirect).toBe('error');
    expect(blobRequests[0]?.headers.get('Authorization')).toBeNull();
    expect(blobRequests[0]?.headers.get('DPoP')).toBeNull();
    expect(blobRequests[0]?.headers.get('Cookie')).toBeNull();
  });

  it('fails closed on stale or mismatched capabilities before the Blob hop', async () => {
    const data = await fixture();
    const mismatched = artifactDownloadCapabilityResponseCodec.encode({
      packageId,
      version,
      artifact: {
        ...data.release.artifact,
        sha256: 'f'.repeat(64),
      },
      signingKeyId,
      download: {
        url: signingUrl,
        validUntil: '2026-07-24T12:05:00.000Z',
      },
    });
    const fetch = vi.fn(async () => response(
      new TextEncoder().encode(JSON.stringify(mismatched)),
      'application/json',
    ));
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability: fetch,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    })).rejects.toBeInstanceOf(WorkshopPrivateArtifactReadError);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('never includes the signed URL in public errors', async () => {
    const data = await fixture();
    const fetch = vi.fn()
      .mockResolvedValueOnce(response(data.capabilityBytes, 'application/json'))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }));
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability: fetch,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    const error = await client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(WorkshopPrivateArtifactReadError);
    expect(JSON.stringify(error)).not.toContain(signingUrl);
    expect((error as Error).message).not.toContain(signingUrl);
  });

  it('rejects artifact length and digest mismatches', async () => {
    const data = await fixture();
    const fetch = vi.fn()
      .mockResolvedValueOnce(response(data.capabilityBytes, 'application/json'))
      .mockResolvedValueOnce(response(
        new Uint8Array([9, 8, 7, 0]),
        'application/vnd.daoyuan.dymod+zip',
      ));
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability: fetch,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    })).rejects.toBeInstanceOf(WorkshopPrivateArtifactReadError);
  });
});
