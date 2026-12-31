import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import * as Effect from 'effect/Effect';

import { causeReport } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  MaterializedRegistryReadError,
  type MaterializedReleaseDocumentEvidence,
} from '@daoyuan/registry/server/materialized/registry-reader';
import { readWorkshopReleaseDocument } from './materialized-runtime';

const { kept, loadSnapshot, offline } = vi.hoisted(() => ({
  /** Documents verified earlier under the cached generation, by `package@version`. */
  kept: new Map<string, ReleaseDocument>(),
  loadSnapshot: vi.fn(),
  offline: new Error('Offline'),
}));
vi.mock('@daoyuan/registry/server/materialized/read-runtime', () => ({
  createWorkshopMaterializedRegistryRuntime: () => ({
    loadSnapshot,
    fetchReleaseDocumentBytes: async () => { throw offline; },
    releaseDocuments: {
      reuse: ((_snapshot, { packageId, version }, verify) => {
        const document = kept.get(`${packageId}@${version}`);
        return document ? Effect.succeed(document) : verify;
      }) satisfies MaterializedReleaseDocumentEvidence['reuse'],
    },
  }),
}));

const identity = { packageId: 'dlc:daoyuan.winter', version: '1.0.0' };
const indexSha256 = 'c'.repeat(64);
const day = 86_400_000;
const now = Date.now();
const descriptor = {
  schemaVersion: 1, trustDomain: 'preview', generation: '1',
  createdAt: new Date(now - day).toISOString(), expiresAt: new Date(now + 6 * day).toISOString(),
  contentBaseUrl: 'https://workshop-content.example/',
  indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`, indexSha256, indexByteLength: 1,
  signature: { algorithm: 'Ed25519', keyId: 'preview-registry-v1', value: 'A'.repeat(86) },
};
const index = { packages: [{
  packageId: identity.packageId, availability: 'available',
  releases: [{ version: identity.version, availability: 'yanked', releaseDocument: { pathname: 'release.json', byteLength: 1 } }],
}] };

beforeAll(() => {
  loadSnapshot.mockResolvedValue({ descriptor, index });
  vi.stubEnv('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', 'https://workshop-content.example');
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
  vi.stubEnv('DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY', JSON.stringify({
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      keys: {
        'preview-registry-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: 'A'.repeat(43),
        },
      },
    },
  }));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('ReleaseDocument admission', () => {
  it('hides a yanked release from authoring but surfaces a read outage for frozen review', async () => {
    await expect(runPromise(readWorkshopReleaseDocument(identity, 'available'))).resolves.toBeNull();
    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed')))
      .rejects.toMatchObject({ code: 'MATERIALIZED_RELEASE_DOCUMENT_READ_FAILED', cause: offline });
  });

  it('reuses a verified document without another fetch, and still refuses a yanked release to authoring', async () => {
    const document = {} as ReleaseDocument;
    kept.set(`${identity.packageId}@${identity.version}`, document);
    try {
      const read = await runPromise(readWorkshopReleaseDocument(identity, 'listed'));
      expect(read?.document).toBe(document);
      await expect(runPromise(readWorkshopReleaseDocument(identity, 'available'))).resolves.toBeNull();
    } finally { kept.clear(); }
  });

  it('distinguishes a missing package from an expired snapshot', async () => {
    await expect(runPromise(readWorkshopReleaseDocument({ ...identity, packageId: 'dlc:daoyuan.other' }, 'listed')))
      .resolves.toBeNull();
    loadSnapshot.mockResolvedValueOnce({ descriptor: { ...descriptor, createdAt: new Date(now - 8 * day).toISOString(), expiresAt: descriptor.createdAt }, index });
    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed')))
      .rejects.toMatchObject({ code: 'REGISTRY_SNAPSHOT_EXPIRED' });
  });

  it('declares an unavailable Registry and leaves any other rejection a defect', async () => {
    const report = (raised: Error) => {
      loadSnapshot.mockRejectedValueOnce(raised);
      return runPromise(Effect.map(Effect.flip(Effect.sandbox(readWorkshopReleaseDocument(identity, 'listed'))), causeReport));
    };
    const outage = new MaterializedRegistryReadError();
    const bug = new TypeError('not a function');

    await expect(report(outage)).resolves.toMatchObject({ kind: 'failure', primary: { error: outage } });
    await expect(report(bug)).resolves.toMatchObject({ kind: 'defect', primary: { error: bug } });
  });
});
