import { emptyTavernSnapshot } from '../../testing/tavern-snapshot';
import { encodeWorkshopTavernSnapshotBytesV1 } from '@daoyuan/domain/tavern/testing/snapshot-writers';
import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';

import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@daoyuan/previewer/domain/limits';
import { REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';

import {
  decodeWorkshopPreviewWorkerRequest,
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerViewStateHeaderSchema,
} from './protocol';
import {
  projectWorkshopWorkerException,
  restoreWorkshopWorkerException,
} from './worker-exception';

const emptyState = previewViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  baseline: 0,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

describe('Workshop preview Worker message protocol', () => {
  it('writes plain request and response messages', () => {
    const request = encodeWorkshopPreviewWorkerRequest({
      kind: 'import-card',
      sessionRevision: 4,
      actionId: 'action_4',
      cardBytes: new Uint8Array([1, 2, 3]),
    });
    const response = encodeWorkshopPreviewWorkerResponse({
      kind: 'state',
      sessionRevision: 4,
      actionId: 'action_4',
      state: emptyState,
    });

    expect(response).toMatchObject({
      kind: 'state',
      state: {
        projection: {
          packages: [],
          capabilities: { repair: false },
        },
      },
    });
    expect(JSON.stringify(response)).not.toMatch(
      /installedReleases|packageIntents|locks|exclusions/u,
    );
    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request);
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response);
    expect(() => workshopPreviewWorkerViewStateHeaderSchema.parse({
      ...emptyState,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'checking',
      },
    })).toThrow();
  });

  it('accepts a bounded restore of unique replacement targets and rejects retired component actions', () => {
    const request = encodeWorkshopPreviewWorkerRequest({
      kind: 'restore-replacement-targets',
      sessionRevision: 4,
      actionId: 'restore_targets',
      targets: [
        { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection_1' },
        { packageId: 'mod:daoyuan.owner', entryId: 'entry-1' },
      ],
    });

    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request);
    for (const targets of [
      [],
      [
        { packageId: 'daoyuan.core', entryId: 'same' },
        { packageId: 'daoyuan.core', entryId: 'same' },
      ],
      [{ packageId: 'daoyuan.core', entryId: 'entry', extra: true }],
    ]) {
      expect(() => decodeWorkshopPreviewWorkerRequest({
        kind: 'restore-replacement-targets',
        sessionRevision: 4,
        actionId: 'restore_targets',
        targets,
      })).toThrow();
    }
    for (const kind of ['select-component', 'install-component']) {
      expect(() => decodeWorkshopPreviewWorkerRequest({
        kind,
        sessionRevision: 4,
        actionId: 'component_action',
        componentId: 'daoyuan.worldbook.optional.encounter',
      })).toThrow();
    }
  });

  it('rejects a batch of package intents that names a package twice', () => {
    const batch = (packageIds: readonly string[]) => ({
      kind: 'set-package-intents',
      sessionRevision: 4,
      actionId: 'action_batch',
      intents: packageIds.map((packageId) => ({ packageId, intent: { operation: 'remove' } })),
    });
    const first = 'dlc:daoyuan.first';

    expect(decodeWorkshopPreviewWorkerRequest(batch([first, 'dlc:daoyuan.second']))).toMatchObject({ kind: 'set-package-intents' });
    expect(() => decodeWorkshopPreviewWorkerRequest(batch([first, first]))).toThrow();
  });

  it('preserves action codes with an optional bounded preset-only reason', () => {
    const baseline = {
      kind: 'error',
      sessionRevision: 7,
      actionId: 'package_selection_failure',
      failure: { category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null },
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline);
    const current = encodeWorkshopPreviewWorkerResponse({
      ...baseline,
      failure: { ...baseline.failure, reason: 'preset-only-package' },
    });
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current);
    for (const failure of [
      { ...baseline.failure, code: 'PACKAGE_PRESETS_ONLY' },
      { ...baseline.failure, reason: 'unknown-reason' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({ ...baseline, failure })).toThrow();
    }
  });

  it('carries the failure exception chain as text that structured clone cannot lose', () => {
    const cause = new SyntaxError('Invalid regular expression: /[/');
    const exception = Object.assign(new Error('Preview check failed', { cause }), {
      name: 'LocalPreviewProjectionError',
    });
    const failure = { category: 'internal', code: 'INTERNAL', stage: null } as const;
    const encoded = encodeWorkshopPreviewWorkerResponse({
      kind: 'error', sessionRevision: 1, actionId: 'worker_error',
      failure: { ...failure, exception: projectWorkshopWorkerException(exception) },
    });
    const decoded = decodeWorkshopPreviewWorkerResponse(structuredClone(encoded));
    if (decoded.kind !== 'error' || decoded.failure.exception === undefined) {
      throw new TypeError('Expected an error response with its exception');
    }
    const restored = restoreWorkshopWorkerException(decoded.failure.exception);
    expect(restored).toMatchObject({
      name: 'LocalPreviewProjectionError', message: exception.message, stack: exception.stack,
      cause: { name: 'SyntaxError', message: cause.message, stack: cause.stack },
    });

    // A cloned Error loses its name and, in WebKit, its cause.
    expect(() => decodeWorkshopPreviewWorkerResponse({ ...encoded, failure: { ...failure, exception } }))
      .toThrow();
  });

  it('accepts input failures with optional bounded resource diagnostics', () => {
    const baseline = {
      kind: 'error', sessionRevision: 1, actionId: 'invalid_input',
      failure: { category: 'input', code: 'CARD_INVALID', stage: null },
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline);
    const failure = { ...baseline.failure, reason: 'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
      resourceViolation: { resource: 'json-depth', limit: 32, actual: 33, stage: 'json-structure' },
    } as const;
    const current = encodeWorkshopPreviewWorkerResponse({ ...baseline, failure });
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current);
    for (const resourceViolation of [
      { ...failure.resourceViolation, actual: Infinity },
      { ...failure.resourceViolation, actual: -1 },
      { ...failure.resourceViolation, resource: 'private-path' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({ ...current, failure: { ...failure, resourceViolation } })).toThrow();
    }
  });

  it('materializes closure observability in current state responses', () => {
    const response = encodeWorkshopPreviewWorkerResponse({
      kind: 'state',
      sessionRevision: 4,
      actionId: 'action_4',
      state: emptyState,
    });
    if (response.kind !== 'state') throw new Error('Expected state response');
    expect(response.state.projection).toHaveProperty('closure', null);
  });

  it('accepts failures with optional bounded import diagnostics', () => {
    const baseline = {
      kind: 'error', sessionRevision: 1, actionId: 'import_failure',
      failure: { category: 'internal', code: 'INTERNAL', stage: null },
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline);
    const current = encodeWorkshopPreviewWorkerResponse({
      ...baseline,
      failure: { ...baseline.failure, diagnostic: {
        stage: 'automatic-check', code: 'LOCAL_PREVIEW_PROJECTION_INVALID',
      } },
    });
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current);
    if (current.kind !== 'error') throw new Error('Expected error response');
    const errorData = current;
    for (const diagnostic of [
      { stage: 'private snapshot contents', code: 'LOCAL_PREVIEW_PROJECTION_INVALID' },
      { stage: 'snapshot-import', code: 'https://private.example/secret' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({
        ...errorData, failure: { ...errorData.failure, diagnostic },
      })).toThrow();
    }
  });

  it('preserves structured resolver failures', () => {
    const current = encodeWorkshopPreviewWorkerResponse({
      kind: 'error',
      sessionRevision: 7,
      actionId: 'resolver_failure',
      failure: {
        category: 'resolver',
        code: 'RESOLVER_FAILED',
        stage: 'wasm-initialization',
      },
    });
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current);
  });

  it('carries a bounded Tavern snapshot without reverse character-card bytes', () => {
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
      ...emptyTavernSnapshot(),
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
    });
    const encoded = encodeWorkshopPreviewWorkerRequest({
      kind: 'import-tavern-snapshot',
      sessionRevision: 5,
      actionId: 'action_5',
      snapshotId: 'snapshot_0123456789',
      snapshotBytes,
    });

    expect(decodeWorkshopPreviewWorkerRequest(encoded)).toMatchObject({
      kind: 'import-tavern-snapshot',
      snapshotId: 'snapshot_0123456789',
      snapshotBytes,
    });
    expect(encoded).not.toHaveProperty('cardBytes');
  });

  it('strips unknown members and rejects Envelope-wrapped messages', () => {
    const request = {
      kind: 'bootstrap-registry',
      sessionRevision: 1,
      actionId: 'bootstrap',
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    } as const;
    const decoded = decodeWorkshopPreviewWorkerRequest({
      ...request,
      trustRoot: {
        keys: [{ keyId: 'runtime-key-must-not-expand-trust' }],
      },
    });
    expect(decoded).toEqual(request);
    expect('trustRoot' in decoded).toBe(false);
    const response = {
      kind: 'snapshot-expired',
      sessionRevision: 1,
      actionId: 'expired',
      state: emptyState,
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response);
    expect(() => decodeWorkshopPreviewWorkerRequest({ schemaVersion: 4, data: request })).toThrow();
    expect(() => decodeWorkshopPreviewWorkerResponse({ schemaVersion: 4, data: response })).toThrow();
  });

  it('accepts Tavern transfers through the installation cap and rejects cap + 1', () => {
    const request = {
      kind: 'import-tavern-snapshot',
      sessionRevision: 5,
      actionId: 'large_tavern',
      snapshotId: 'snapshot_0123456789',
      snapshotBytes: new Uint8Array(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes),
    } as const;
    const decoded = decodeWorkshopPreviewWorkerRequest(request);
    if (decoded.kind !== 'import-tavern-snapshot') {
      throw new TypeError('Expected Tavern snapshot request');
    }
    expect(decoded.snapshotBytes).toBe(request.snapshotBytes);
    expect(() => decodeWorkshopPreviewWorkerRequest({
      ...request, snapshotBytes: new Uint8Array(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes + 1),
    })).toThrow();
  });

  it('round-trips actual verification and direct local-edit actions', () => {
    const actions = [
      {
        kind: 'prepare-actual-release-documents',
        sessionRevision: 9,
        actionId: 'prepare_actual',
      },
      {
        kind: 'complete-actual-release-documents',
        sessionRevision: 9,
        actionId: 'complete_actual',
        requestId: 'actual_ticket',
        documents: [{ bytes: new Uint8Array([1]) }],
      },
      {
        kind: 'apply-direct-switch',
        sessionRevision: 9,
        actionId: 'switch_package',
        action: {
          kind: 'set-owner-activation',
          target: {
            kind: 'package',
            id: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.clock',
          },
          enabled: false,
          ignoredNestedMember: true,
        },
      },
      {
        kind: 'apply-package-content',
        sessionRevision: 9,
        actionId: 'restore_entry',
        packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.clock',
        version: '1.2.3',
        operation: {
          kind: 'restore-entry-original',
          entryId: 'entry_018f0000-0000-7000-8000-000000000001',
          ignoredNestedMember: true,
        },
      },
    ] as const;

    const decoded = actions.map((data) => decodeWorkshopPreviewWorkerRequest(data));

    expect(decoded.map(({ kind }) => kind)).toEqual([
      'prepare-actual-release-documents',
      'complete-actual-release-documents',
      'apply-direct-switch',
      'apply-package-content',
    ]);
    expect(JSON.stringify(decoded)).not.toContain('ignoredNestedMember');
  });

  it('round-trips repair actions and final verdicts', () => {
    const request = encodeWorkshopPreviewWorkerRequest({
      kind: 'repair',
      sessionRevision: 10,
      actionId: 'repair_dependencies',
    });
    const state = previewViewStateSchema.parse({
      ...emptyState,
      analysis: {
        status: 'verdict',
        verdict: 'valid',
        reason: null,
      },
      projection: {
        ...emptyState.projection,
        kind: 'resolved',
        graph: {
          ...emptyState.projection.graph,
          verdict: {
            status: 'verdict',
            verdict: 'valid',
            reason: null,
            diagnosticCodes: [],
          },
        },
        overlay: {
          ...emptyState.projection.overlay,
          state: 'clear',
        },
      },
    });
    const response = encodeWorkshopPreviewWorkerResponse({
      kind: 'state',
      sessionRevision: 10,
      actionId: 'repair_dependencies',
      state,
    });

    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request);
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response);
  });

  it('retains transferred byte ownership and enforces every cap before domain work', () => {
    const original = new Uint8Array([1, 2, 3]);
    const decoded = decodeWorkshopPreviewWorkerRequest({
      kind: 'import-card',
      sessionRevision: 1,
      actionId: 'copy',
      cardBytes: original,
    });
    if (decoded.kind !== 'import-card') throw new TypeError('Expected card request');
    expect(decoded.cardBytes).toBe(original);

    const oversizedCases = [
      {
        kind: 'bootstrap-registry',
        descriptorBytes: new Uint8Array(
          REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES + 1,
        ),
        indexBytes: new Uint8Array(1),
      },
      {
        kind: 'bootstrap-registry',
        descriptorBytes: new Uint8Array(1),
        indexBytes: new Uint8Array(REGISTRY_INDEX_MAX_CANONICAL_BYTES + 1),
      },
      {
        kind: 'import-card',
        cardBytes: new Uint8Array(
          LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes + 1,
        ),
      },
    ] as const;
    for (const [index, value] of oversizedCases.entries()) {
      expect(() => decodeWorkshopPreviewWorkerRequest({
        ...value,
        sessionRevision: index + 1,
        actionId: `oversized_${index}`,
      })).toThrow();
    }
  });

  it('accepts the ReleaseDocument aggregate cap and rejects individual or aggregate excess', () => {
    expect(() => decodeWorkshopPreviewWorkerRequest({
      kind: 'complete-release-documents',
      sessionRevision: 1,
      actionId: 'rd_individual',
      requestId: 'ticket_1',
      documents: [{
        bytes: new Uint8Array(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES + 1),
      }],
    })).toThrow();

    // Every document stays inside the per-document cap; only their sum grows.
    const documentCap = RELEASE_DOCUMENT_MAX_CANONICAL_BYTES;
    const aggregateLengths = [
      ...Array.from({ length: Math.floor(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / documentCap) }, () => documentCap),
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES % documentCap,
    ];
    expect(aggregateLengths.reduce((total, length) => total + length, 0))
      .toBe(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES);
    expect(aggregateLengths.every(length => length > 0 && length <= documentCap)).toBe(true);
    const documents = aggregateLengths.map(length => ({ bytes: new Uint8Array(length) }));
    const data = {
      kind: 'complete-release-documents', sessionRevision: 2,
      actionId: 'rd_aggregate', requestId: 'ticket_2', documents,
    };
    expect(() => decodeWorkshopPreviewWorkerRequest(data)).not.toThrow();
    documents[documents.length - 1] = { bytes: new Uint8Array(aggregateLengths.at(-1)! + 1) };
    expect(() => decodeWorkshopPreviewWorkerRequest(data)).toThrow();
  });

  it('strips private-shaped additions around the projection, which the Worker already stripped', () => {
    const decoded = decodeWorkshopPreviewWorkerResponse({
      kind: 'state',
      sessionRevision: 3,
      actionId: 'privacy',
      raw: { content: 'PRIVATE_ROOT' },
      state: {
        ...emptyState,
        cardName: 'PRIVATE_CARD_NAME',
        localHash: 'PRIVATE_HASH',
        card: {
          status: 'generic',
          coreVersion: null,
          sourceName: 'PRIVATE_SOURCE_NAME',
        },
      },
    });

    const serialized = JSON.stringify(decoded);
    expect(serialized).not.toContain('PRIVATE_');
    expect(serialized).not.toContain('cardName');
    expect(serialized).not.toContain('localHash');
    expect(serialized).not.toContain('sourceName');
    // Parsed once in the Worker, the projection reaches the page as it was sent.
    if (decoded.kind !== 'state') throw new TypeError('Expected a state');
    expect(decoded.state.projection).toBe(emptyState.projection);
    expect(() => decodeWorkshopPreviewWorkerResponse({
      kind: 'state', sessionRevision: 3, actionId: 'missing', state: { ...emptyState, projection: undefined },
    })).toThrow();
  });
});
