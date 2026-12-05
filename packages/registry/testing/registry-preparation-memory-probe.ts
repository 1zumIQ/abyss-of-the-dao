import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { z } from 'zod';

import type { WorkshopBlobPlatformPort } from '@daoyuan/blob/workshop';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';
import type { DymodSigningKeyring, DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import { createDrizzleWorkshopPublicationPersistence } from '@daoyuan/publication/server/drizzle-persistence';
import { workshopRegistryPublicationBusinessPort } from '@daoyuan/publication/server/registry-publication-business-port';

import { createDrizzleRegistryPublicationPersistence } from '../src/server/publication/drizzle-persistence';
import { registryPublicationHandoff } from '../src/server/publication/handoff';
import { createWorkshopRegistryPublicationService } from '../src/server/publication/service';
import { createMemoryProbeSamples } from './memory-probe-samples';

// The Registry preparation step of one release, then its replay, against a
// database the parent test seeded and dumped after the earlier publication
// steps. Only preparation runs in this capped process.
const [shape, directory] = process.argv.slice(2);
assert(shape === 'first-release' && directory !== undefined);

// Written by the parent test in the same run, so it carries no envelope.
const inputSchema = z.object({
  fence: z.object({ releasePublicationId: z.string(), attemptId: z.string() }),
  manifestKey: z.object({ keyId: z.string(), spkiBase64: z.string() }),
  artifact: z.object({
    pathname: z.string(),
    url: z.string(),
    contentType: z.string(),
    contentDisposition: z.string(),
    cacheControl: z.string(),
    etag: z.string(),
    size: z.number(),
    uploadedAt: z.iso.datetime().transform(value => new Date(value)),
  }),
});
const input = inputSchema.parse(JSON.parse(await readFile(join(directory, 'input.json'), 'utf8')));
const artifactBytes = await readFile(join(directory, 'artifact.bin'));

const { samples, sample } = createMemoryProbeSamples();

function unused(capability: string): never {
  throw new Error(`Registry preparation does not use ${capability}`);
}

const blobPlatform: WorkshopBlobPlatformPort = {
  environment: 'preview',
  privateStore: {
    access: 'private',
    async get(pathname) {
      if (pathname !== input.artifact.pathname) unused(`private object ${pathname}`);
      return {
        metadata: input.artifact,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(artifactBytes);
            controller.close();
          },
        }),
      };
    },
    async head(pathname) {
      if (pathname !== input.artifact.pathname) unused(`private object ${pathname}`);
      return input.artifact;
    },
    put: () => unused('private writes'),
    delete: () => unused('private deletes'),
  },
  publicStore: {
    access: 'public',
    get: () => unused('the public store'),
    head: () => unused('the public store'),
    put: () => unused('the public store'),
    delete: () => unused('the public store'),
  },
};

const registryKey = Object.freeze({
  trustDomain: 'preview' as const,
  keyId: 'preview-registry-memory-probe',
  privateKey: generateKeyPairSync('ed25519').privateKey,
});
const signingKeys: DymodSigningKeyring = Object.freeze({
  trustDomain: 'preview',
  activeKeyId: registryKey.keyId,
  keyIds: [registryKey.keyId],
  getActiveSigningKey: () => registryKey,
  getSigningKey: (keyId) => keyId === registryKey.keyId ? registryKey : undefined,
  requireSigningKey: (keyId) => keyId === registryKey.keyId ? registryKey : unused(`signing key ${keyId}`),
});
const manifestPublicKey = createPublicKey({
  key: Buffer.from(input.manifestKey.spkiBase64, 'base64'),
  format: 'der',
  type: 'spki',
});
const trustedPublicKeys: DymodTrustedPublicKeyRegistry = Object.freeze({
  trustDomain: 'preview',
  keyIds: [input.manifestKey.keyId],
  getPublicKey: (keyId) => keyId === input.manifestKey.keyId ? manifestPublicKey : undefined,
});

const database = new PGlite({ loadDataDir: new Blob([await readFile(join(directory, 'pglite.tar'))]) });
await database.waitReady;
const workshopDatabase = drizzle(database, { schema }) as unknown as WorkshopDatabase;

const service = createWorkshopRegistryPublicationService({
  registryPersistence: createDrizzleRegistryPublicationPersistence(),
  publicationPersistence: createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff),
  publicationBusiness: workshopRegistryPublicationBusinessPort,
  runTransaction: operation => workshopDatabase.transaction(operation),
  blobPlatform,
  currentPointerStore: {
    readFresh: () => unused('the current pointer'),
    createIfAbsent: () => unused('the current pointer'),
    compareAndSwap: () => unused('the current pointer'),
  },
  signingKeys,
  trustedPublicKeys,
  loadCardManifests: () => unused('card manifests'),
  contentBaseUrl: 'https://workshop-content.example/',
  deferCleanupOutbox: undefined,
});

sample('loaded');
const prepared = await service.prepareRegistryPublication({ fence: input.fence });
sample('prepared');
const replay = await service.prepareRegistryPublication({ fence: input.fence });
const pendingRequestIds = await service.readPendingRequestIds();
await database.close();
process.stdout.write(`${JSON.stringify({
  registryRequestId: prepared.registryRequestId,
  replayRequestId: replay.registryRequestId,
  pendingRequestIds,
  samples,
})}\n`);
