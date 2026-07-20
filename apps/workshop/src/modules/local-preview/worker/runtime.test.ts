import { describe, expect, it, vi } from 'vitest';

import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  createRegistrySnapshotProtectedSignatureBytesV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
  registrySnapshotDescriptorWireSchemaV1,
  releaseDocumentWireSchemaV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistryIndexWireV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';

import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerRequestV1,
  type WorkshopPreviewWorkerResponseV1,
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
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const keyId = 'workshop-preview-worker-v1';
const createdAt = '2026-07-20T00:00:00.000Z';
const expiresAt = '2026-07-27T00:00:00.000Z';
const encoder = new TextEncoder();

type SignedFixture = Awaited<ReturnType<typeof createSignedFixture>>;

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

async function createSignedFixture(): Promise<Readonly<{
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
      styleOrder: [],
    },
    readme: '',
    styles: {},
    assets: {},
  } as const;
  const releaseDocument = encodeRegistryCanonicalJson(
    releaseDocumentWireSchemaV1,
    releaseDocumentInput,
  );
  const releaseDocumentSha256 = await sha256(releaseDocument.bytes);
  const index = {
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{
        version,
        availability: 'available',
        displayName: releaseDocumentInput.package.displayName,
        summary: releaseDocumentInput.summary,
        publishedAt: createdAt,
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 0,
          characterEntries: 0,
          regexEntries: 1,
          styles: 0,
          assets: 0,
        },
        dependencies: releaseDocumentInput.dependencies,
        conflicts: {},
        artifact: {
          ...releaseDocumentInput.artifact,
          pathname: `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
        },
        releaseDocument: {
          pathname: `packages/${packageRecordId}/releases/${version}`
            + '/release-document.json',
          sha256: releaseDocumentSha256,
          byteLength: releaseDocument.byteLength,
          mediaType: 'application/json',
        },
      }],
    }],
  } satisfies RegistryIndexWireV1;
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

function createCardBytes(privateSuffix = 'ALPHA'): Uint8Array<ArrayBuffer> {
  const marker = `[DLC][PRIVATE_TITLE_${privateSuffix}][${version}]`
    + `[${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`;
  return Uint8Array.from(encoder.encode(JSON.stringify({
    data: {
      name: `PRIVATE_CARD_${privateSuffix}`,
      character_book: { entries: [] },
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
  onFirstCardMerge?: () => void | Promise<void>;
}>) {
  const responses: WorkshopPreviewWorkerResponseV1[] = [];
  const runtime = new WorkshopPreviewWorkerRuntime({
    postMessage(message) {
      responses.push(decodeWorkshopPreviewWorkerResponse(message));
    },
    acceptRegistrySnapshotBytes: options.acceptance
      ?? createAcceptancePort(options.fixture),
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
    async send(
      payload: WorkerRequestPayload,
      actionId = `action_${revision + 1}`,
    ): Promise<WorkshopPreviewWorkerResponseV1[]> {
      responses.length = 0;
      revision += 1;
      await runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId,
      } as WorkshopPreviewWorkerRequestV1));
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
      } as WorkshopPreviewWorkerRequestV1));
    },
    currentRevision: () => revision,
  };
}

type WorkerRequestPayload =
  WorkshopPreviewWorkerRequestV1 extends infer Request
    ? Request extends WorkshopPreviewWorkerRequestV1
      ? Omit<Request, 'sessionRevision' | 'actionId'>
      : never
    : never;

function finalState(responses: readonly WorkshopPreviewWorkerResponseV1[]) {
  const response = [...responses].reverse().find(({ kind }) => kind === 'state');
  if (!response || response.kind !== 'state') throw new TypeError('Expected state');
  return response.state;
}

describe('Workshop preview Worker runtime', () => {
  it('pins Registry bytes, preserves first-card intents, and resets a replacement immediately', async () => {
    const fixture = await createSignedFixture();
    const firstMerge = vi.fn();
    const harness = createHarness({ fixture, onFirstCardMerge: firstMerge });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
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
    expect(replacementProgress.state.card).toBeNull();
    expect(replacementProgress.state.packageIntents).toEqual([]);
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
    expect(finalState(imported)).toEqual(expect.objectContaining({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'check-incomplete',
      },
      card: expect.objectContaining({ status: 'generic' }),
      installedReleases: [],
    }));
    expect(JSON.stringify(imported)).not.toContain('PRIVATE_');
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
