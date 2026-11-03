import { afterEach, describe, expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';
import type { LocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain';
import {
  WorkshopPreviewWorkerRuntime,
  type WorkshopPreviewWorkerTimer,
} from '@daoyuan/previewer/worker/runtime';
import {
  WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES,
  acceptWorkshopRegistrySnapshotBytes,
  acceptWorkshopRegistrySnapshotBytesValue,
} from '@daoyuan/registry/client';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

import {
  WorkshopPreviewBootstrapError,
} from '@daoyuan/previewer/workshop/client/errors';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewWorkerLike,
} from '@daoyuan/previewer/workshop/client/session';
import { reportCaughtWorkshopBrowserFailure } from '@daoyuan/workshop-observability/failure';

const contentBaseUrl = 'https://workshop-content.example/';
const keyId = 'workshop-preview-session-integration-v1';
const createdAt = Date.parse('2026-07-20T00:00:00.000Z');
const expiresAt = Date.parse('2026-07-27T00:00:00.000Z');

const inertTimer: WorkshopPreviewWorkerTimer = Object.freeze({
  set: () => Symbol('preview-expiry'),
  clear: () => undefined,
});

const unusedSolver: LocalPreviewSolverKernelV1 = Object.freeze({
  async solve() {
    throw new TypeError('The bootstrap integration must not invoke the solver');
  },
  memoryByteLength: () => null,
});

type WorkerMessageListener = (event: MessageEvent<unknown>) => void;
type WorkerErrorListener = (event: Event) => void;

function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

async function createSignedRegistryFixture() {
  const indexIdentity = await identifyRegistryIndex({
    schemaVersion: 1,
    cardManifests: [],
    packages: [],
  });
  const keyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) {
    throw new TypeError('Expected an Ed25519 key pair');
  }
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: new Date(createdAt).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    contentBaseUrl,
    indexPath:
      `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    ).buffer,
  ));
  const descriptor = {
    ...unsignedDescriptor,
    signature: {
      ...unsignedDescriptor.signature,
      value: encodeBase64Url(signature),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const descriptorBytes = Uint8Array.from(encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  ).bytes);
  const indexBytes = Uint8Array.from(indexIdentity.bytes);
  const rawPublicKey = new Uint8Array(
    await nativeSubtleForTest().exportKey('raw', keyPair.publicKey),
  );

  const publicKeyRegistryJson = dymodPublicKeyRegistryCodec.encodeJson({
    trustDomain: 'preview',
    keys: {
      [keyId]: {
        algorithm: 'Ed25519',
        format: 'raw',
        encoding: 'base64url',
        value: encodeBase64Url(rawPublicKey),
      },
    },
  });
  vi.stubEnv(
    WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    publicKeyRegistryJson,
  );
  vi.stubEnv(
    WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.contentBaseUrl,
    contentBaseUrl,
  );

  return Object.freeze({ descriptorBytes, indexBytes });
}

function createInProcessWorker(now: () => number): WorkshopPreviewWorkerLike {
  const messages = new Set<WorkerMessageListener>();
  const messageErrors = new Set<WorkerMessageListener>();
  const errors = new Set<WorkerErrorListener>();
  const runtime = new WorkshopPreviewWorkerRuntime({
    reportFailure: reportCaughtWorkshopBrowserFailure,
    postMessage(message) {
      const event = new MessageEvent('message', {
        data: structuredClone(message),
      });
      queueMicrotask(() => {
        for (const listener of messages) listener(event);
      });
    },
    acceptRegistrySnapshotBytes: async (input) => {
      const accepted = await acceptWorkshopRegistrySnapshotBytesValue(input);
      return Object.freeze({
        descriptor: accepted.descriptor,
        index: accepted.index,
      });
    },
    resolverKernel: unusedSolver,
    now,
    timer: inertTimer,
  });

  return {
    addEventListener(type, listener): void {
      if (type === 'message') messages.add(listener as WorkerMessageListener);
      else if (type === 'messageerror') {
        messageErrors.add(listener as WorkerMessageListener);
      } else {
        errors.add(listener as WorkerErrorListener);
      }
    },
    removeEventListener(type, listener): void {
      if (type === 'message') messages.delete(listener as WorkerMessageListener);
      else if (type === 'messageerror') {
        messageErrors.delete(listener as WorkerMessageListener);
      } else {
        errors.delete(listener as WorkerErrorListener);
      }
    },
    postMessage(message, transfer = []): void {
      const cloned = structuredClone(message, { transfer: [...transfer] });
      void runtime.handleMessage(cloned).catch(() => {
        const event = new Event('error');
        for (const listener of errors) listener(event);
      });
    },
    terminate(): void {
      runtime.dispose();
      messages.clear();
      messageErrors.clear();
      errors.clear();
    },
  };
}

async function createAcceptedMainHandle() {
  const fixture = await createSignedRegistryFixture();
  const handle = await acceptWorkshopRegistrySnapshotBytes({
    ...fixture,
    observedAtEpochMilliseconds: expiresAt - 1,
  });
  return Object.freeze({ fixture, handle });
}

function createSession(
  fixture: Awaited<ReturnType<typeof createAcceptedMainHandle>>,
  input: Readonly<{
    workerObservedAt: number;
    alterIndexBytes?: (bytes: Uint8Array) => Uint8Array;
  }>,
): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    lifecycleTarget: null,
    workerFactory: () => createInProcessWorker(
      () => input.workerObservedAt,
    ),
    registryBytes: {
      async loadForWorker() {
        fixture.handle.assertFreshAt(expiresAt - 1);
        const indexBytes = fixture.handle.copyIndexBytes();
        return {
          source: 'current',
          descriptorBytes: fixture.handle.copyDescriptorBytes(),
          indexBytes: input.alterIndexBytes?.(indexBytes) ?? indexBytes,
        };
      },
    },
    registryResources: {
      fetchReleaseDocuments: async () => [],
    },
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Workshop preview Session Registry transfer integration', () => {
  it('maps a real Worker re-acceptance TOCTOU expiry to SNAPSHOT_EXPIRED', async () => {
    const fixture = await createAcceptedMainHandle();
    expect(fixture.handle.isFreshAt(expiresAt - 1)).toBe(true);

    const session = createSession(fixture, {
      workerObservedAt: expiresAt,
    });
    const error = await session.start().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({
      stage: 'worker-bootstrap',
      workerFailure: expect.objectContaining({ code: 'SNAPSHOT_EXPIRED' }),
      registryFailureReason: 'DESCRIPTOR_EXPIRED',
    });
    expect(session.getRegistrySnapshotSource()).toBeNull();
    session.dispose();
  });

  it('keeps the real acceptor output compatible with independent Index verification', async () => {
    const fixture = await createAcceptedMainHandle();
    const session = createSession(fixture, {
      workerObservedAt: expiresAt - 1,
    });

    await expect(session.start()).resolves.toMatchObject({
      readOnly: false,
      analysis: { reason: 'pending-card-context' },
    });
    expect(session.getRegistrySnapshotSource()).toBe('current');
    session.dispose();
  });

  it('still rejects an Index altered after the main acceptance', async () => {
    const fixture = await createAcceptedMainHandle();
    const session = createSession(fixture, {
      workerObservedAt: expiresAt - 1,
      alterIndexBytes(bytes) {
        const altered = Uint8Array.from(bytes);
        altered[altered.byteLength - 1] ^= 0xff;
        return altered;
      },
    });
    const error = await session.start().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(WorkshopPreviewBootstrapError);
    expect(error).toMatchObject({
      stage: 'worker-bootstrap',
      workerFailure: expect.objectContaining({ code: 'REGISTRY_INVALID' }),
      cause: {
        cause: {
          cause: {
            message: expect.stringContaining('INDEX_INTEGRITY_INVALID'),
            cause: expect.any(Error),
          },
        },
      },
    });
    expect(session.getRegistrySnapshotSource()).toBeNull();
    session.dispose();
  });
});
