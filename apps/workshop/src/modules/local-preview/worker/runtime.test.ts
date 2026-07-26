import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { initSync, solve_json as solveJson } from '#resolver-wasm';

import {
  createJsonLocalPreviewSolverKernelV1,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain';

import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  createRegistrySnapshotProtectedSignatureBytesV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
  packageListQueryCodec,
  registrySnapshotDescriptorWireSchemaV1,
  releaseDocumentWireSchemaV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistryIndex,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';

import {
  decodeWorkshopConsumerReleaseContentResponse,
  encodeWorkshopConsumerReleaseContentRequest,
  type WorkshopConsumerReleaseContentRequestV1,
  type WorkshopConsumerReleaseContentResponseV1,
} from './consumer-release-content-protocol';
import {
  decodeWorkshopConsumerRegistryResponse,
  encodeWorkshopConsumerRegistryRequest,
  type WorkshopConsumerRegistryQueryV1,
  type WorkshopConsumerRegistryResponseV1,
} from './consumer-registry-protocol';
import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerRequestV4,
  type WorkshopPreviewWorkerResponseV4,
} from './protocol';
import {
  WorkshopPreviewWorkerRuntime,
  type WorkshopPreviewWorkerRegistryAcceptancePort,
  type WorkshopPreviewWorkerTimer,
} from './runtime';

const contentBaseUrl = 'https://workshop-content.example/';
const packageId = 'dlc:daoyuan.worker_fixture';
const version = '2.0.0';
const artifactSha256 = '2'.repeat(64);
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const stylePath = 'assets/worker-fixture.css';
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const keyId = 'workshop-preview-worker-v1';
const createdAt = '2026-07-20T00:00:00.000Z';
const expiresAt = '2026-07-27T00:00:00.000Z';
const encoder = new TextEncoder();
let resolverKernel: LocalPreviewSolverKernelV1;
const incompleteResolverKernel: LocalPreviewSolverKernelV1 = Object.freeze({
  async solve() {
    return {
      schemaVersion: 1,
      status: 'incomplete',
      reason: 'resource-exhausted',
      metrics: {
        solverIterations: 0,
        decisions: 0,
        dependencyLookups: 0,
        prioritizations: 0,
        maxConflictCount: 0,
        elapsedMs: 0,
      },
    };
  },
  memoryByteLength: () => null,
});

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../../../generated/resolver/workshop_resolver_bg.wasm',
    import.meta.url,
  )));
  const memory = initSync({ module: wasmBytes }).memory;
  resolverKernel = createJsonLocalPreviewSolverKernelV1({
    solveJson,
    memoryByteLength: () => memory.buffer.byteLength,
  });
});

type SignedFixture = Awaited<ReturnType<typeof createSignedFixture>>;

function fixturePackageId(packageIndex: number): string {
  return packageIndex === 0
    ? packageId
    : `${packageId}_${packageIndex.toString().padStart(3, '0')}`;
}

function fixtureArtifactSha256(packageIndex: number): string {
  return packageIndex === 0
    ? artifactSha256
    : packageIndex.toString(16).padStart(64, '0');
}

function fixturePackageRecordId(packageIndex: number): string {
  return `018f0000-0000-7000-8000-${(packageIndex + 2).toString().padStart(12, '0')}`;
}

function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

async function createSignedFixture(
  packageCount = 1,
  releaseReadme = '',
  includeCardManifest = false,
): Promise<Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorBytes: Uint8Array<ArrayBuffer>;
  indexBytes: Uint8Array<ArrayBuffer>;
  releaseDocumentBytes: Uint8Array<ArrayBuffer>;
  rawPublicKey: Uint8Array;
}>> {
  const releaseDocumentInput = {
    schemaVersion: 1,
    package: {
      type: 'dlc',
      id: packageId,
      name: packageId.slice('dlc:'.length),
      version,
      displayName: 'Worker fixture release',
    },
    summary: 'A strict Worker fixture release',
    artifact: {
      sha256: artifactSha256,
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'regex',
        defaultEnabled: true,
        content: {
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: 'Worker fixture entry',
          disabled: false,
          runOnEdit: false,
          findRegex: 'fixture',
          trimStrings: [],
          replaceString: 'PRIVATE_RELEASE_BODY',
          placement: [1],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    },
    ordering: {
      worldbookOrder: [],
      regexOrder: [entryId],
      styleOrder: [stylePath],
    },
    readme: releaseReadme,
    styles: { [stylePath]: 'PRIVATE_STYLE_BODY' },
    assets: {},
  } as const;
  const releaseDocument = encodeRegistryCanonicalJson(
    releaseDocumentWireSchemaV1,
    releaseDocumentInput,
  );
  const releaseDocumentSha256 = await sha256(releaseDocument.bytes);
  const packages = Array.from({ length: packageCount }, (_, packageIndex) => {
    const indexedPackageId = fixturePackageId(packageIndex);
    const indexedArtifactSha256 = fixtureArtifactSha256(packageIndex);
    const indexedPackageRecordId = fixturePackageRecordId(packageIndex);
    return {
      packageId: indexedPackageId,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{
        version,
        availability: 'available',
        displayName: packageIndex === 0
          ? releaseDocumentInput.package.displayName
          : `Worker fixture release ${packageIndex}`,
        summary: releaseDocumentInput.summary,
        publishedAt: createdAt,
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 0,
          characterEntries: 0,
          regexEntries: 1,
          styles: 1,
          assets: 0,
        },
        dependencies: releaseDocumentInput.dependencies,
        conflicts: {},
        thumbnail: null,
        artifact: {
          ...releaseDocumentInput.artifact,
          sha256: indexedArtifactSha256,
        },
        releaseDocument: {
          pathname: `packages/${indexedPackageRecordId}/releases/${version}`
            + '/release-document.json',
          sha256: releaseDocumentSha256,
          byteLength: releaseDocument.byteLength,
          mediaType: 'application/json',
        },
      }],
    } satisfies RegistryIndex['packages'][number];
  });
  const index = {
    schemaVersion: 3,
    cardManifests: includeCardManifest ? [{
      coreVersion: '5.2.0',
      source: {
        catalogVersion: 'v52',
        formalName: 'PRIVATE_CARD_ALPHA',
        aliases: [],
        contentHash: `sha256:${'f'.repeat(64)}`,
      },
      components: [{
        id: 'daoyuan.core',
        displayName: '道源核心',
        description: '',
        required: true,
        memberEntryIds: ['daoyuan.worldbook.core_lore'],
        dependencies: {},
        conflicts: {},
      }],
      entries: [{
        entryId: 'daoyuan.worldbook.core_lore',
        kind: 'worldbook',
        defaultEnabled: true,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: 7,
          sourceName: 'Core Lore',
          contentHash: `sha256:${'e'.repeat(64)}`,
        },
      }],
    }] : [],
    packages,
  } satisfies RegistryIndex;
  const indexIdentity = await identifyRegistryIndex(index);
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected Ed25519 key pair');
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt,
    expiresAt,
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign(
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
  return Object.freeze({
    descriptor,
    descriptorBytes: Uint8Array.from(encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).bytes),
    indexBytes: Uint8Array.from(indexIdentity.bytes),
    releaseDocumentBytes: Uint8Array.from(releaseDocument.bytes),
    rawPublicKey: new Uint8Array(await globalThis.crypto.subtle.exportKey(
      'raw',
      keyPair.publicKey,
    )),
  });
}

function createAcceptancePort(
  fixture: SignedFixture,
): WorkshopPreviewWorkerRegistryAcceptancePort {
  return async ({ descriptorBytes, indexBytes, observedAtEpochMilliseconds }) => {
    const descriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      descriptorBytes,
    );
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      descriptor.wire,
      {
        trustDomain: 'preview',
        keyId,
        rawPublicKey: fixture.rawPublicKey,
      },
    );
    assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor.wire,
      observedAtEpochMilliseconds,
    );
    await verifyRegistryIndexBytesAgainstDescriptorV1(
      descriptor.wire,
      indexBytes,
    );
    return Object.freeze({ descriptor: descriptor.wire });
  };
}

function createCardBytes(
  privateSuffix = 'ALPHA',
  includeCoreEntry = false,
): Uint8Array<ArrayBuffer> {
  const marker = `[DLC][PRIVATE_TITLE_${privateSuffix}][${version}]`
    + `[${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`;
  return Uint8Array.from(encoder.encode(JSON.stringify({
    data: {
      name: `PRIVATE_CARD_${privateSuffix}`,
      character_book: {
        entries: includeCoreEntry ? [{
          id: 7,
          comment: 'Core Lore',
          content: 'official',
          enabled: true,
        }] : [],
      },
      extensions: {
        regex_scripts: [{
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: marker,
          disabled: false,
          findRegex: `PRIVATE_REGEX_${privateSuffix}`,
        }],
      },
    },
  })));
}

function createManyPackageCardBytes(packageCount: number): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(encoder.encode(JSON.stringify({
    data: {
      name: 'PRIVATE_CARD_PROFILE_LIMIT',
      character_book: { entries: [] },
      extensions: {
        regex_scripts: Array.from({ length: packageCount }, (_, packageIndex) => ({
          id: `00000000-0000-4000-8000-${(packageIndex + 1).toString().padStart(12, '0')}`,
          scriptName: `[DLC][PRIVATE_TITLE_${packageIndex}][${version}]`
            + `[${fixturePackageId(packageIndex)}`
            + `#${fixtureArtifactSha256(packageIndex).slice(0, 16)}][${entryId}]`,
          disabled: false,
          findRegex: `PRIVATE_REGEX_${packageIndex}`,
        })),
      },
    },
  })));
}

function createTimer() {
  let scheduled: (() => void) | null = null;
  const timer: WorkshopPreviewWorkerTimer = {
    set(callback) {
      scheduled = callback;
      return callback;
    },
    clear(handle) {
      if (scheduled === handle) scheduled = null;
    },
  };
  return {
    timer,
    run(): void {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
  };
}

function createHarness(options: Readonly<{
  fixture: SignedFixture;
  now?: () => number;
  timer?: WorkshopPreviewWorkerTimer;
  acceptance?: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel?: LocalPreviewSolverKernelV1;
  onFirstCardMerge?: () => void | Promise<void>;
  onResponse?(response: WorkshopPreviewWorkerResponseV4): void;
}>) {
  const responses: WorkshopPreviewWorkerResponseV4[] = [];
  const consumerResponses: WorkshopConsumerRegistryResponseV1[] = [];
  const contentResponses: WorkshopConsumerReleaseContentResponseV1[] = [];
  const runtime = new WorkshopPreviewWorkerRuntime({
    postMessage(message) {
      try {
        const response = decodeWorkshopPreviewWorkerResponse(message);
        responses.push(response);
        options.onResponse?.(response);
      } catch {
        try {
          contentResponses.push(
            decodeWorkshopConsumerReleaseContentResponse(message),
          );
        } catch {
          consumerResponses.push(decodeWorkshopConsumerRegistryResponse(message));
        }
      }
    },
    acceptRegistrySnapshotBytes: options.acceptance
      ?? createAcceptancePort(options.fixture),
    resolverKernel: options.resolverKernel ?? incompleteResolverKernel,
    now: options.now ?? (() => Date.parse('2026-07-21T00:00:00.000Z')),
    timer: options.timer,
    hooks: options.onFirstCardMerge
      ? { onFirstCardMerge: options.onFirstCardMerge }
      : undefined,
  });
  let revision = 0;
  return {
    runtime,
    responses,
    consumerResponses,
    contentResponses,
    async send(
      payload: WorkerRequestPayload,
      actionId = `action_${revision + 1}`,
    ): Promise<WorkshopPreviewWorkerResponseV4[]> {
      responses.length = 0;
      revision += 1;
      await runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId,
      } as WorkshopPreviewWorkerRequestV4));
      return [...responses];
    },
    request(
      payload: WorkerRequestPayload,
      actionId = `action_${revision + 1}`,
    ): Promise<boolean> {
      responses.length = 0;
      revision += 1;
      return runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId,
      } as WorkshopPreviewWorkerRequestV4));
    },
    async query(
      query: WorkshopConsumerRegistryQueryV1,
      requestId = 'consumer_request',
    ): Promise<WorkshopConsumerRegistryResponseV1[]> {
      consumerResponses.length = 0;
      await runtime.handleMessage(encodeWorkshopConsumerRegistryRequest({
        channel: 'consumer-registry',
        requestId,
        query,
      }));
      return [...consumerResponses];
    },
    async content(
      request: WorkshopConsumerReleaseContentRequestV1,
    ): Promise<WorkshopConsumerReleaseContentResponseV1[]> {
      contentResponses.length = 0;
      await runtime.handleMessage(
        encodeWorkshopConsumerReleaseContentRequest(request),
      );
      return [...contentResponses];
    },
    currentRevision: () => revision,
  };
}

type WorkerRequestPayload =
  WorkshopPreviewWorkerRequestV4 extends infer Request
    ? Request extends WorkshopPreviewWorkerRequestV4
      ? Omit<Request, 'sessionRevision' | 'actionId'>
      : never
    : never;

function finalState(responses: readonly WorkshopPreviewWorkerResponseV4[]) {
  const response = [...responses].reverse().find(({ kind }) => kind === 'state');
  if (!response || response.kind !== 'state') throw new TypeError('Expected state');
  return response.state;
}

describe('Workshop preview Worker runtime', () => {
  it('lazily verifies and pages one exact public ReleaseDocument', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    const beforeBootstrap = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_before_bootstrap',
      kind: 'open',
      packageId,
      version,
    });
    expect(beforeBootstrap).toEqual([expect.objectContaining({
      status: 'error',
      code: 'REGISTRY_NOT_READY',
    })]);

    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const revision = harness.currentRevision();
    const planResponses = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_open',
      kind: 'open',
      packageId,
      version,
    });
    const plan = planResponses[0];
    expect(plan).toEqual(expect.objectContaining({
      status: 'fetch',
      resource: {
        url: `${contentBaseUrl}packages/${packageRecordId}/releases/${version}`
          + '/release-document.json',
        byteLength: fixture.releaseDocumentBytes.byteLength,
      },
    }));
    if (!plan || plan.status !== 'fetch') throw new TypeError('Expected fetch plan');
    expect(harness.currentRevision()).toBe(revision);

    const completed = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_open',
      kind: 'complete',
      continuationId: plan.continuationId,
      bytes: fixture.releaseDocumentBytes,
    });
    expect(completed).toEqual([expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({ kind: 'overview' }),
    })]);
    expect(JSON.stringify(completed)).not.toContain('PRIVATE_RELEASE_BODY');
    expect(JSON.stringify(completed)).not.toContain('PRIVATE_STYLE_BODY');
    expect(JSON.stringify(completed)).not.toContain('pathname');

    const detail = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_detail',
      kind: 'query',
      packageId,
      version,
      view: { kind: 'entry-detail', entryId, offset: 0 },
    });
    expect(detail).toEqual([expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({ kind: 'entry-detail' }),
    })]);
    expect(JSON.stringify(detail)).toContain('PRIVATE_RELEASE_BODY');

    const styleDetail = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_style_detail',
      kind: 'query',
      packageId,
      version,
      view: { kind: 'style-detail', path: stylePath, offset: 0 },
    });
    expect(styleDetail).toEqual([expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({ kind: 'style-detail' }),
    })]);
    expect(JSON.stringify(styleDetail)).toContain('PRIVATE_STYLE_BODY');

    const cached = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_cached',
      kind: 'open',
      packageId,
      version,
    });
    expect(cached[0]?.status).toBe('success');
    expect(harness.currentRevision()).toBe(revision);

    const replay = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'content_open',
      kind: 'complete',
      continuationId: plan.continuationId,
      bytes: fixture.releaseDocumentBytes,
    });
    expect(replay).toEqual([expect.objectContaining({
      status: 'error',
      code: 'RELEASE_DOCUMENT_INVALID',
    })]);
  });

  it('bounds aggregate ReleaseDocument fetch plans by in-flight bytes', async () => {
    const fixture = await createSignedFixture(9, 'x'.repeat(3_900_000));
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });

    for (let packageIndex = 0; packageIndex < 8; packageIndex += 1) {
      const opened = await harness.content({
        channel: 'consumer-release-content',
        requestId: `large_content_${packageIndex}`,
        kind: 'open',
        packageId: fixturePackageId(packageIndex),
        version,
      });
      expect(opened).toEqual([expect.objectContaining({ status: 'fetch' })]);
    }

    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'large_content_8',
      kind: 'open',
      packageId: fixturePackageId(8),
      version,
    })).toEqual([expect.objectContaining({
      status: 'error',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    })]);
  });

  it('expires pending and verifying content plans without a late success', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const fakeTimer = createTimer();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const opened = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'expires_while_verifying',
      kind: 'open',
      packageId,
      version,
    });
    const plan = opened[0];
    if (!plan || plan.status !== 'fetch') throw new TypeError('Expected fetch plan');

    harness.contentResponses.length = 0;
    const verifying = harness.runtime.handleMessage(
      encodeWorkshopConsumerReleaseContentRequest({
        channel: 'consumer-release-content',
        requestId: 'expires_while_verifying',
        kind: 'complete',
        continuationId: plan.continuationId,
        bytes: fixture.releaseDocumentBytes,
      }),
    );
    await Promise.resolve();
    observedAt = Date.parse(expiresAt);
    fakeTimer.run();
    await verifying;

    expect(harness.contentResponses).toContainEqual(expect.objectContaining({
      requestId: 'expires_while_verifying',
      status: 'error',
      code: 'SNAPSHOT_EXPIRED',
    }));
    expect(harness.contentResponses).not.toContainEqual(expect.objectContaining({
      status: 'success',
    }));

    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'late_complete',
      kind: 'complete',
      continuationId: plan.continuationId,
      bytes: fixture.releaseDocumentBytes,
    })).toEqual([expect.objectContaining({
      status: 'error',
      code: 'SNAPSHOT_EXPIRED',
    })]);
  });

  it('keeps verified cached content readable after snapshot expiry', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const fakeTimer = createTimer();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const opened = await harness.content({
      channel: 'consumer-release-content',
      requestId: 'cache_before_expiry',
      kind: 'open',
      packageId,
      version,
    });
    const plan = opened[0];
    if (!plan || plan.status !== 'fetch') throw new TypeError('Expected fetch plan');
    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'cache_before_expiry',
      kind: 'complete',
      continuationId: plan.continuationId,
      bytes: fixture.releaseDocumentBytes,
    })).toEqual([expect.objectContaining({ status: 'success' })]);

    observedAt = Date.parse(expiresAt);
    fakeTimer.run();

    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'cached_after_expiry',
      kind: 'open',
      packageId,
      version,
    })).toEqual([expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({ kind: 'overview' }),
    })]);
    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'cached_style_after_expiry',
      kind: 'query',
      packageId,
      version,
      view: { kind: 'style-detail', path: stylePath, offset: 0 },
    })).toEqual([expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({ kind: 'style-detail' }),
    })]);
    expect(await harness.content({
      channel: 'consumer-release-content',
      requestId: 'uncached_after_expiry',
      kind: 'open',
      packageId: 'dlc:daoyuan.not_cached',
      version,
    })).toEqual([expect.objectContaining({
      status: 'error',
      code: 'SNAPSHOT_EXPIRED',
    })]);
  });

  it('consumes invalid ReleaseDocument continuations exactly once', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });

    for (const failure of ['wrong-length', 'wrong-continuation'] as const) {
      const requestId = `content_${failure.replace('-', '_')}`;
      const opened = await harness.content({
        channel: 'consumer-release-content',
        requestId,
        kind: 'open',
        packageId,
        version,
      });
      const plan = opened[0];
      if (!plan || plan.status !== 'fetch') {
        throw new TypeError('Expected content fetch plan');
      }
      const invalid = await harness.content({
        channel: 'consumer-release-content',
        requestId,
        kind: 'complete',
        continuationId: failure === 'wrong-continuation'
          ? 'rd_wrong'
          : plan.continuationId,
        bytes: failure === 'wrong-length'
          ? fixture.releaseDocumentBytes.slice(0, -1)
          : fixture.releaseDocumentBytes,
      });
      expect(invalid).toEqual([expect.objectContaining({
        status: 'error',
        code: 'RELEASE_DOCUMENT_INVALID',
      })]);

      const replay = await harness.content({
        channel: 'consumer-release-content',
        requestId,
        kind: 'complete',
        continuationId: plan.continuationId,
        bytes: fixture.releaseDocumentBytes,
      });
      expect(replay).toEqual([expect.objectContaining({
        status: 'error',
        code: 'RELEASE_DOCUMENT_INVALID',
      })]);
    }
  });

  it('queries the pinned Index without claiming or changing the mutation lane', async () => {
    const fixture = await createSignedFixture();
    let finishMerge!: () => void;
    const mergeStarted = new Promise<void>((resolve) => {
      finishMerge = resolve;
    });
    let enterMerge!: () => void;
    const enteredMerge = new Promise<void>((resolve) => {
      enterMerge = resolve;
    });
    const harness = createHarness({
      fixture,
      onFirstCardMerge: async () => {
        enterMerge();
        await mergeStarted;
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const mutation = harness.request({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    });
    await enteredMerge;
    const revisionWhileMutationRuns = harness.currentRevision();

    const queryResponses = await harness.query({
      kind: 'directory',
      query: packageListQueryCodec.encode({
        query: null,
        type: 'all',
        cursor: null,
        limit: 30,
      }),
    }, 'directory_during_mutation');

    expect(harness.currentRevision()).toBe(revisionWhileMutationRuns);
    expect(queryResponses).toEqual([expect.objectContaining({
      channel: 'consumer-registry',
      requestId: 'directory_during_mutation',
      status: 'success',
      result: expect.objectContaining({
        kind: 'directory',
        projection: expect.objectContaining({
          schemaVersion: 2,
          data: expect.objectContaining({
            items: [expect.objectContaining({ packageId })],
          }),
        }),
      }),
    })]);

    finishMerge();
    await mutation;
    const state = finalState(harness.responses);
    expect(state.transition).toBe('first-card-merged');
    expect(state.card).not.toBeNull();
  });

  it('returns request-scoped readiness and not-found results without preview state', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });

    expect(await harness.query({
      kind: 'latest-package',
      packageId,
    }, 'before_bootstrap')).toEqual([{
      channel: 'consumer-registry',
      requestId: 'before_bootstrap',
      status: 'error',
      code: 'REGISTRY_NOT_READY',
    }]);
    expect(harness.responses).toHaveLength(0);

    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const bootstrapState = finalState(harness.responses);
    const missingPackageId = 'dlc:daoyuan.not_in_pinned_index';
    expect(await harness.query({
      kind: 'exact-release',
      packageId: missingPackageId,
      version: '1.0.0',
    }, 'missing_release')).toEqual([{
      channel: 'consumer-registry',
      requestId: 'missing_release',
      status: 'success',
      result: {
        kind: 'not-found',
        resource: 'package',
      },
    }]);
    expect(finalState(harness.responses)).toEqual(bootstrapState);
  });

  it('projects direct intent, preserves first-card intent, and resets only a committed replacement', async () => {
    const fixture = await createSignedFixture();
    const firstMerge = vi.fn();
    const harness = createHarness({ fixture, onFirstCardMerge: firstMerge });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const stagedIntent = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    });
    expect(finalState(stagedIntent).projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({
          ownerId: packageId,
          versions: { actual: null, proposed: null },
          availability: { actual: null, proposed: 'unresolved' },
          attention: 'warning',
          blocked: false,
        })],
      },
      diff: { summary: { changedNodes: 1, changedEntries: 0 } },
    });
    const firstImport = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    });
    const firstState = finalState(firstImport);

    expect(firstState.transition).toBe('first-card-merged');
    expect(firstState.packageIntents).toHaveLength(1);
    expect(firstState.installedReleases).toEqual([expect.objectContaining({
      packageId,
      version,
      status: 'available',
    })]);
    expect(firstState.projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({ ownerId: packageId })],
      },
    });
    const firstPlan = await harness.send({
      kind: 'prepare-release-documents',
      selections: [{ packageId, version }],
    });
    expect(firstPlan).toContainEqual(expect.objectContaining({
      kind: 'release-document-fetch-plan',
      resources: [expect.objectContaining({
        url: expect.stringContaining('/release-document.json'),
      })],
    }));
    expect(firstMerge).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(firstImport)).not.toContain('PRIVATE_');

    const failedReplacement = await harness.send({
      kind: 'import-card',
      cardBytes: encoder.encode('{'),
    });
    const replacementProgress = failedReplacement.find(
      ({ kind }) => kind === 'progress',
    );
    expect(replacementProgress?.kind).toBe('progress');
    if (replacementProgress?.kind !== 'progress') throw new TypeError('Expected progress');
    expect(replacementProgress.state.card).toEqual(firstState.card);
    expect(replacementProgress.state.packageIntents).toEqual(firstState.packageIntents);
    expect(replacementProgress.state.projection).toEqual(firstState.projection);
    expect(failedReplacement.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'CARD_INVALID',
    }));

    const nextImport = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('BETA'),
    });
    expect(finalState(nextImport)).toEqual(expect.objectContaining({
      transition: 'card-replaced',
      packageIntents: [],
      undoDepth: 0,
      locks: 0,
      exclusions: 0,
    }));
    expect(firstMerge).toHaveBeenCalledTimes(1);
  });

  it('atomically commits a real WASM selection after document hydration', async () => {
    const fixture = await createSignedFixture(1, '', true);
    const harness = createHarness({ fixture, resolverKernel });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('ALPHA', true),
    });
    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      (response) => response.kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected actual hydration plan');
    }
    const actualCompletion = await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    const hydratedActual = finalState(actualCompletion);
    expect(hydratedActual.closure).toMatchObject({ status: 'complete' });

    const resolving = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    const plan = resolving.find(
      (response) => response.kind === 'release-document-fetch-plan',
    );
    if (!plan || plan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected resolver hydration plan');
    }
    expect(resolving.some(({ kind }) => kind === 'state')).toBe(false);
    expect(plan.resources).toEqual([expect.objectContaining({
      byteLength: fixture.releaseDocumentBytes.byteLength,
    })]);

    const proposalCompletion = await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    const committed = finalState(proposalCompletion);
    expect(committed).toMatchObject({
      analysis: {
        status: 'verdict',
        verdict: 'valid-with-warnings',
        reason: null,
      },
      packageIntents: [{
        packageId,
        operation: 'pin',
        version,
      }],
      closure: { status: 'complete', releases: 1 },
      undoDepth: 1,
      projection: {
        kind: 'resolved',
        graph: {
          nodes: expect.arrayContaining([expect.objectContaining({
            ownerId: packageId,
            versions: { actual: version, proposed: version },
          })]),
        },
      },
    });

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.packageIntents).toEqual([]);
    expect(undone.projection.graph.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ownerId: packageId,
        versions: { actual: version, proposed: version },
      }),
    ]));
  });

  it('keeps direct removal package-level until ReleaseDocument verification', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const imported = finalState(await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    }));
    expect(imported.projection).toMatchObject({
      kind: 'actual-only',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({ ownerId: packageId })],
      },
      diff: { summary: { hasChanges: false, changedEntries: 0 } },
    });

    const removed = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));
    const removedItem = removed.projection.diff.groups
      .flatMap(({ items }) => items)
      .find(({ ownerId }) => ownerId === packageId);

    expect(removed.projection.kind).toBe('intent-overlay');
    expect(removed.projection.graph.verdict.status).toBe('no-verdict');
    expect(removedItem).toMatchObject({
      groupId: 'removed',
      entryGroups: [],
    });
    expect(removed.projection.diff.summary.changedEntries).toBe(0);
  });

  it('rolls back a direct intent that exceeds the bounded projection profile', async () => {
    const fixture = await createSignedFixture(129);
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    for (let packageIndex = 0; packageIndex < 128; packageIndex += 1) {
      const accepted = finalState(await harness.send({
        kind: 'set-package-intent',
        packageId: fixturePackageId(packageIndex),
        intent: { operation: 'add-unlocked' },
      }));
      expect(accepted.packageIntents).toHaveLength(packageIndex + 1);
    }

    const rejected = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(128),
      intent: { operation: 'add-unlocked' },
    });
    expect(rejected.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    }));

    const afterUndo = finalState(await harness.send({ kind: 'undo' }));
    expect(afterUndo.packageIntents).toHaveLength(127);
    expect(afterUndo.projection.graph.nodes).toHaveLength(127);
  });

  it('expires from the stable state after an over-profile candidate is rolled back', async () => {
    const fixture = await createSignedFixture(129);
    let expiryCheck = 0;
    let armExpiry = false;
    const harness = createHarness({
      fixture,
      now: () => {
        if (!armExpiry) return Date.parse(createdAt);
        expiryCheck += 1;
        return expiryCheck >= 3 ? Date.parse(expiresAt) : Date.parse(createdAt);
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    for (let packageIndex = 0; packageIndex < 128; packageIndex += 1) {
      await harness.send({
        kind: 'set-package-intent',
        packageId: fixturePackageId(packageIndex),
        intent: { operation: 'add-unlocked' },
      });
    }

    armExpiry = true;
    const rejected = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(128),
      intent: { operation: 'add-unlocked' },
    });
    const expired = rejected.find(({ kind }) => kind === 'snapshot-expired');
    if (!expired || expired.kind !== 'snapshot-expired') {
      throw new TypeError('Expected snapshot expiry');
    }
    expect(expired.state.packageIntents).toHaveLength(128);
    expect(expired.state.projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        nodes: expect.arrayContaining([
          expect.objectContaining({ ownerId: fixturePackageId(127) }),
        ]),
        verdict: { status: 'no-verdict', reason: 'snapshot-expired' },
      },
    });
    expect(expired.state.projection.graph.nodes).toHaveLength(128);
    expect(rejected.at(-1)).toEqual(expired);
  });

  it('restores the previous card when a replacement exceeds the projection profile', async () => {
    const fixture = await createSignedFixture(129);
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const initial = finalState(await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    }));
    expect(initial.installedReleases).toHaveLength(1);

    const rejected = await harness.send({
      kind: 'import-card',
      cardBytes: createManyPackageCardBytes(129),
    });
    expect(rejected.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    }));

    const afterRemoval = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));
    expect(afterRemoval.installedReleases).toHaveLength(1);
    expect(afterRemoval.installedReleases[0]?.packageId).toBe(packageId);
  });

  it('keeps generic local preview available when Registry acceptance fails', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({
      fixture,
      acceptance: async () => {
        throw new Error('unavailable');
      },
    });
    const bootstrap = await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    expect(bootstrap.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'REGISTRY_INVALID',
    }));

    const imported = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    });
    const importedState = finalState(imported);
    expect(importedState).toEqual(expect.objectContaining({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'check-incomplete',
      },
      card: expect.objectContaining({ status: 'generic' }),
      installedReleases: [],
    }));
    expect(importedState.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      reason: 'network-incomplete',
    });
    expect(JSON.stringify(imported)).not.toContain('PRIVATE_');
  });

  it('imports structured Tavern snapshots and reports their captured coverage', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });

    const imported = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshot: {
        snapshotId: 'snapshot_0123456789',
        cardName: 'Character',
        installation: null,
        worldbookEntries: [],
        regexes: [],
        externalRegexes: [],
        coverage: {
          primaryWorldbook: true,
          managedWorldbooks: true,
          characterRegexes: true,
          globalRegexes: true,
          presetRegexes: true,
          runtime: true,
          extensions: true,
        },
        environment: {
          runtime: {
            sillyTavernVersion: '1.18.0',
            tavernHelperVersion: '4.8.19',
          },
          extensions: [],
        },
        diagnostics: [],
      },
    });

    expect(finalState(imported).card).toMatchObject({
      status: 'generic',
      coverage: 'complete',
    });
    expect(JSON.stringify(imported)).not.toContain('snapshot_0123456789');
  });

  it('issues one-use authenticated ReleaseDocument fetch plans and keeps closure on expiry', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const fakeTimer = createTimer();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });
    const incompletePlan = await harness.send({
      kind: 'prepare-release-documents',
      selections: [],
    });
    expect(incompletePlan).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'release-document-fetch-plan' }),
    ]));
    expect(incompletePlan.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'PACKAGE_SELECTION_INVALID',
    }));
    const planResponses = await harness.send({
      kind: 'prepare-release-documents',
      selections: [{ packageId, version }],
    });
    const plan = planResponses.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!plan || plan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected fetch plan');
    }
    expect(plan.resources).toEqual([{
      url: `${contentBaseUrl}packages/${packageRecordId}/releases/${version}`
        + '/release-document.json',
      byteLength: fixture.releaseDocumentBytes.byteLength,
    }]);
    const hydrated = await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    expect(finalState(hydrated).closure).toEqual(expect.objectContaining({
      status: 'complete',
      releases: 1,
      entries: 1,
    }));

    const replay = await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    expect(replay.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'PACKAGE_SELECTION_INVALID',
    }));

    observedAt = Date.parse(expiresAt);
    harness.responses.length = 0;
    fakeTimer.run();
    const expired = harness.responses.at(-1);
    expect(expired?.kind).toBe('snapshot-expired');
    if (expired?.kind !== 'snapshot-expired') throw new TypeError('Expected expiry');
    expect(expired.state.readOnly).toBe(true);
    expect(expired.state.card).not.toBeNull();
    expect(expired.state.closure).not.toBeNull();
    expect(expired).toMatchObject({
      sessionRevision: harness.currentRevision(),
      actionId: expect.any(String),
    });
    expect(expired.state.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      reason: 'snapshot-expired',
    });

    observedAt = Date.parse(createdAt);
    const afterClockRollback = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    expect(afterClockRollback.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'READ_ONLY',
    }));
  });

  it('keeps the expired projection stable when the clock crosses expiry after progress', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse(createdAt);
    let expireAfterProgress = false;
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      onResponse(response) {
        if (expireAfterProgress && response.kind === 'progress') {
          expireAfterProgress = false;
          observedAt = Date.parse(expiresAt);
        }
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });

    expireAfterProgress = true;
    const crossedExpiry = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    expect(crossedExpiry).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'snapshot-expired' }),
      expect.objectContaining({ kind: 'error', code: 'READ_ONLY' }),
    ]));

    observedAt = Date.parse(createdAt);
    const afterClockRollback = await harness.send({ kind: 'undo' });
    const progress = afterClockRollback.find(({ kind }) => kind === 'progress');
    if (!progress || progress.kind !== 'progress') {
      throw new TypeError('Expected progress');
    }
    expect(progress.state).toMatchObject({
      readOnly: true,
      analysis: { reason: 'snapshot-expired' },
      projection: {
        graph: {
          verdict: { status: 'no-verdict', reason: 'snapshot-expired' },
        },
      },
    });
  });

  it('drops stale async imports and invalidates in-flight results at expiry', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const fakeTimer = createTimer();
    let releaseFirst!: () => void;
    const firstBarrier = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let hookCalls = 0;
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
      onFirstCardMerge: () => {
        hookCalls += 1;
        return hookCalls === 1 ? firstBarrier : undefined;
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });

    const first = harness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('SLOW'),
    }, 'slow_action');
    await Promise.resolve();
    const second = harness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('FAST'),
    }, 'fast_action');
    await second;
    const committed = finalState(harness.responses);
    expect(committed.transition).toBe('first-card-merged');
    releaseFirst();
    await first;
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toHaveLength(1);

    let releaseExpiryAction!: () => void;
    const expiryBarrier = new Promise<void>((resolve) => {
      releaseExpiryAction = resolve;
    });
    const expiryHarness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
      onFirstCardMerge: () => expiryBarrier,
    });
    await expiryHarness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const inFlight = expiryHarness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('EXPIRES'),
    });
    await Promise.resolve();
    observedAt = Date.parse(expiresAt);
    expiryHarness.responses.length = 0;
    fakeTimer.run();
    releaseExpiryAction();
    await inFlight;
    expect(expiryHarness.responses).toEqual([
      expect.objectContaining({
        kind: 'snapshot-expired',
        state: expect.objectContaining({ card: null, readOnly: true }),
      }),
    ]);
  });

  it('advances the async commit fence for a higher revision with a reused action ID', async () => {
    const fixture = await createSignedFixture();
    let releaseImport!: () => void;
    let markImportEntered!: () => void;
    const importEntered = new Promise<void>((resolve) => {
      markImportEntered = resolve;
    });
    const importBarrier = new Promise<void>((resolve) => {
      releaseImport = resolve;
    });
    const harness = createHarness({
      fixture,
      onFirstCardMerge: () => {
        markImportEntered();
        return importBarrier;
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    }, 'bootstrap_once');

    harness.responses.length = 0;
    const slowImport = harness.runtime.handleMessage(
      encodeWorkshopPreviewWorkerRequest({
        kind: 'import-card',
        sessionRevision: 2,
        actionId: 'slow_import',
        cardBytes: createCardBytes('SLOW_REPLAY_FENCE'),
      }),
    );
    await importEntered;
    await harness.runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
      kind: 'undo',
      sessionRevision: 3,
      actionId: 'bootstrap_once',
    }));
    expect(harness.responses.at(-1)).toEqual(expect.objectContaining({
      kind: 'stale',
      sessionRevision: 3,
      actionId: 'bootstrap_once',
    }));

    releaseImport();
    await slowImport;
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toEqual([]);
  });

  it('preserves the last committed preview when replacement observes expiry first', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const fakeTimer = createTimer();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timer: fakeTimer.timer,
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });
    const planResponses = await harness.send({
      kind: 'prepare-release-documents',
      selections: [{ packageId, version }],
    });
    const plan = planResponses.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!plan || plan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected fetch plan');
    }
    await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });

    observedAt = Date.parse(expiresAt);
    const replacement = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('EXPIRED_REPLACEMENT'),
    });
    const expired = replacement.find(({ kind }) => kind === 'snapshot-expired');
    const progress = replacement.find(({ kind }) => kind === 'progress');
    expect(expired?.kind).toBe('snapshot-expired');
    expect(progress?.kind).toBe('progress');
    if (expired?.kind !== 'snapshot-expired' || progress?.kind !== 'progress') {
      throw new TypeError('Expected expiry and progress states');
    }
    expect(expired.state.card).not.toBeNull();
    expect(expired.state.closure).not.toBeNull();
    expect(progress.state.card).toEqual(expired.state.card);
    expect(progress.state.closure).toEqual(expired.state.closure);
    expect(replacement.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      code: 'READ_ONLY',
    }));
  });

  it('rejects replayed revisions and action IDs without repeating side effects', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    }, 'bootstrap_once');
    const replayRequest = encodeWorkshopPreviewWorkerRequest({
      kind: 'set-package-intent',
      sessionRevision: 2,
      actionId: 'intent_once',
      packageId,
      intent: { operation: 'add-unlocked' },
    });
    harness.responses.length = 0;
    await harness.runtime.handleMessage(replayRequest);
    await harness.runtime.handleMessage(replayRequest);
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toHaveLength(1);
    expect(harness.responses.at(-1)).toEqual(expect.objectContaining({ kind: 'stale' }));

    const reusedActionId = encodeWorkshopPreviewWorkerRequest({
      kind: 'undo',
      sessionRevision: 3,
      actionId: 'intent_once',
    });
    harness.responses.length = 0;
    await harness.runtime.handleMessage(reusedActionId);
    expect(harness.responses).toEqual([
      expect.objectContaining({ kind: 'stale' }),
    ]);
  });
});
