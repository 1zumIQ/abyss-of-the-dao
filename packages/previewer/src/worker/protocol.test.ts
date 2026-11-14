import { describe, expect, it } from 'vitest';
import { encodeWorkshopTavernSnapshotBytesV1 } from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@daoyuan/previewer/domain/limits';
import { REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import {
  WorkshopPreviewWorkerMessageSchemaVersion,
  decodeWorkshopPreviewWorkerRequest,
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerCurrentViewStateSchema,
} from './protocol';
import {
  projectWorkshopWorkerException,
  restoreWorkshopWorkerException,
} from './worker-exception';

const emptyState = workshopPreviewWorkerCurrentViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

describe('Workshop preview Worker message protocol', () => {
  it('writes only the current request and response Envelopes', () => {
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

    expect(request.schemaVersion).toBe(WorkshopPreviewWorkerMessageSchemaVersion);
    expect(response.schemaVersion).toBe(WorkshopPreviewWorkerMessageSchemaVersion);
    expect(response.data).toMatchObject({
      kind: 'state',
      state: {
        projection: {
          packages: [],
          capabilities: { repair: false },
        },
      },
    });
    expect(JSON.stringify(response.data)).not.toMatch(
      /installedReleases|packageIntents|locks|exclusions/u,
    );
    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request.data);
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response.data);
    expect(() => workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...emptyState,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'checking',
      },
    })).toThrow();
  });

  it('accepts the current component selection action and rejects the retired install action', () => {
    const request = encodeWorkshopPreviewWorkerRequest({
      kind: 'select-component',
      sessionRevision: 4,
      actionId: 'select_component',
      componentId: 'daoyuan.worldbook.optional.encounter',
    });

    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request.data);
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: {
        kind: 'install-component',
        sessionRevision: 4,
        actionId: 'install_component',
        componentId: 'daoyuan.worldbook.optional.encounter',
      },
    })).toThrow();
  });

  it('preserves action codes with an optional bounded preset-only reason', () => {
    const baseline = {
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: {
        kind: 'error',
        sessionRevision: 7,
        actionId: 'package_selection_failure',
        failure: { category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null },
      },
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline.data);
    const current = encodeWorkshopPreviewWorkerResponse({
      ...baseline.data,
      failure: { ...baseline.data.failure, reason: 'preset-only-package' },
    });
    expect(current.schemaVersion).toBe(WorkshopPreviewWorkerMessageSchemaVersion);
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current.data);
    for (const failure of [
      { ...baseline.data.failure, code: 'PACKAGE_PRESETS_ONLY' },
      { ...baseline.data.failure, reason: 'unknown-reason' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({
        ...baseline,
        data: { ...baseline.data, failure },
      })).toThrow();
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

    // v3 carried a cloned Error, whose name and (in WebKit) cause did not survive.
    const clonedErrorData = { ...encoded.data, failure: { ...failure, exception } };
    expect(() => decodeWorkshopPreviewWorkerResponse({ schemaVersion: 3, data: clonedErrorData }))
      .toThrow();
    expect(() => decodeWorkshopPreviewWorkerResponse({ ...encoded, data: clonedErrorData }))
      .toThrow();
  });

  it('accepts input failures with optional bounded resource diagnostics', () => {
    const baseline = { schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion, data: {
      kind: 'error', sessionRevision: 1, actionId: 'invalid_input',
      failure: { category: 'input', code: 'CARD_INVALID', stage: null },
    } } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline.data);
    const failure = { ...baseline.data.failure, reason: 'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
      resourceViolation: { resource: 'json-depth', limit: 32, actual: 33, stage: 'json-structure' },
    } as const;
    const current = encodeWorkshopPreviewWorkerResponse({ ...baseline.data, failure });
    expect(current.schemaVersion).toBe(WorkshopPreviewWorkerMessageSchemaVersion);
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current.data);
    for (const resourceViolation of [
      { ...failure.resourceViolation, actual: Infinity },
      { ...failure.resourceViolation, actual: -1 },
      { ...failure.resourceViolation, resource: 'private-path' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({ ...current, data: { ...current.data, failure: { ...failure, resourceViolation } } })).toThrow();
    }
    expect(decodeWorkshopPreviewWorkerRequest({ schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion, data: {
      kind: 'import-card', sessionRevision: 1, actionId: 'import_card', cardBytes: new Uint8Array([1]),
    } })).toMatchObject({ kind: 'import-card' });
  });

  it('rejects frozen v1 projection bytes from another Worker build', () => {
    // Frozen bytes of the released Worker (revision e693288). They cannot enter
    // a new same-build session and fail closed if explicitly submitted.
    const shippedV1StateMessage = `{
      "schemaVersion": 1,
      "data": {
        "kind": "state",
        "sessionRevision": 4,
        "actionId": "action_4",
        "state": {
          "analysis": { "status": "no-verdict", "verdict": null, "reason": "pending-card-context" },
          "readOnly": false,
          "card": null,
          "undoDepth": 0,
          "packageIntentDirection": null,
          "projection": {
            "kind": "empty",
            "packages": [],
            "capabilities": { "repair": false, "tavernApply": null },
            "graph": {
              "nodes": [],
              "edges": [],
              "unresolvedRelations": [],
              "componentChoices": [],
              "verdict": { "status": "no-verdict", "verdict": null, "reason": "pending-card-context", "diagnosticCodes": [] },
              "summary": { "nodeCount": 0, "edgeCount": 0, "addedNodes": 0, "removedNodes": 0, "changedNodes": 0, "conflictNodes": 0, "blockedNodes": 0, "unresolvedRelations": 0, "accessibleText": "依赖图共 0 个节点、0 条关系；准备激活组件 0 项，准备切换角色池方案 0 项，准备安装扩展 0 项，将停用组件 0 项，将卸载扩展 0 项，已调整 0 项，需要处理 0 项" }
            },
            "diff": { "groups": [], "summary": { "hasChanges": false, "changedNodes": 0, "changedEntries": 0, "unchangedNodes": 0, "accessibleText": "当前没有准备中的调整" } },
            "overlay": { "state": "no-verdict", "title": "请选择角色卡", "description": "选择后即可检查已安装扩展和已激活组件。", "ariaLive": "polite", "items": [], "minimumConflict": null, "highlightedNodeIds": [], "highlightedEdgeIds": [], "highlightedUnresolvedRelationIds": [], "accessibleText": "请选择角色卡。选择后即可检查已安装扩展和已激活组件。" }
          }
        }
      }
    }`;

    expect(() => decodeFrozenBytes(
      { decode: decodeWorkshopPreviewWorkerResponse },
      shippedV1StateMessage,
    )).toThrow();
  });

  it('materializes closure observability in current state responses', () => {
    const response = encodeWorkshopPreviewWorkerResponse({
      kind: 'state',
      sessionRevision: 4,
      actionId: 'action_4',
      state: emptyState,
    });
    if (response.data.kind !== 'state') throw new Error('Expected state response');
    expect(response.data.state.projection).toHaveProperty('closure', null);
  });

  it('accepts failures with optional bounded import diagnostics', () => {
    const baseline = { schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion, data: {
      kind: 'error', sessionRevision: 1, actionId: 'import_failure',
      failure: { category: 'internal', code: 'INTERNAL', stage: null },
    } } as const;
    expect(decodeWorkshopPreviewWorkerResponse(baseline)).toEqual(baseline.data);
    const current = encodeWorkshopPreviewWorkerResponse({
      ...baseline.data,
      failure: { ...baseline.data.failure, diagnostic: {
        stage: 'automatic-check', code: 'LOCAL_PREVIEW_PROJECTION_INVALID',
      } },
    });
    expect(current.schemaVersion).toBe(WorkshopPreviewWorkerMessageSchemaVersion);
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current.data);
    if (current.data.kind !== 'error') throw new Error('Expected error response');
    const errorData = current.data;
    for (const diagnostic of [
      { stage: 'private snapshot contents', code: 'LOCAL_PREVIEW_PROJECTION_INVALID' },
      { stage: 'snapshot-import', code: 'https://private.example/secret' },
    ]) {
      expect(() => decodeWorkshopPreviewWorkerResponse({ ...current, data: {
        ...errorData, failure: { ...errorData.failure, diagnostic },
      } })).toThrow();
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
    expect(decodeWorkshopPreviewWorkerResponse(current)).toEqual(current.data);
  });

  it('carries a bounded Tavern snapshot without reverse character-card bytes', () => {
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: null,
      componentSelection: null,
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
        regexExecution: true,
      },
      environment: {
        runtime: {
          sillyTavernVersion: '1.18.0',
          tavernHelperVersion: '4.8.19',
        },
        regexExecution: {
          extensionEnabled: true,
          characterAllowed: true,
          activePreset: null,
        },
        extensions: [],
      },
      diagnostics: [],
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
    expect(encoded.data).not.toHaveProperty('cardBytes');
  });

  it('strips same-version additions and fails closed for old or unknown versions', () => {
    const decoded = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      ignoredEnvelopeMember: 'ignored',
      data: {
        kind: 'bootstrap-registry',
        sessionRevision: 1,
        actionId: 'bootstrap',
        descriptorBytes: new Uint8Array([1]),
        indexBytes: new Uint8Array([2]),
        trustRoot: {
          keys: [{ keyId: 'runtime-key-must-not-expand-trust' }],
        },
      },
    });

    expect(decoded).toEqual({
      kind: 'bootstrap-registry',
      sessionRevision: 1,
      actionId: 'bootstrap',
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    });
    expect('trustRoot' in decoded).toBe(false);
    const responseData = {
      kind: 'snapshot-expired',
      sessionRevision: 1,
      actionId: 'expired',
      state: emptyState,
    } as const;
    expect(decodeWorkshopPreviewWorkerResponse({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: responseData,
    })).toEqual(responseData);
    for (const schemaVersion of [1, 2, 0, -1, '3', null, undefined, 12, 99]) {
      expect(() => decodeWorkshopPreviewWorkerRequest({
        schemaVersion,
        data: decoded,
      })).toThrow();
      expect(() => decodeWorkshopPreviewWorkerResponse({
        schemaVersion,
        data: responseData,
      })).toThrow();
    }
  });

  it('accepts Tavern transfers through the installation cap and rejects cap + 1', () => {
    const request = {
      kind: 'import-tavern-snapshot',
      sessionRevision: 5,
      actionId: 'large_tavern',
      snapshotId: 'snapshot_0123456789',
      snapshotBytes: new Uint8Array(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes),
    } as const;
    const decoded = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: request,
    });
    if (decoded.kind !== 'import-tavern-snapshot') {
      throw new TypeError('Expected Tavern snapshot request');
    }
    expect(decoded.snapshotBytes).toBe(request.snapshotBytes);
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: { ...request, snapshotBytes: new Uint8Array(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes + 1) },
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

    const decoded = actions.map((data) => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data,
    }));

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
    const state = workshopPreviewWorkerCurrentViewStateSchema.parse({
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

    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request.data);
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response.data);
  });

  it('retains transferred byte ownership and enforces every cap before domain work', () => {
    const original = new Uint8Array([1, 2, 3]);
    const decoded = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: {
        kind: 'import-card',
        sessionRevision: 1,
        actionId: 'copy',
        cardBytes: original,
      },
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
        schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
        data: {
          ...value,
          sessionRevision: index + 1,
          actionId: `oversized_${index}`,
        },
      })).toThrow();
    }
  });

  it('accepts the ReleaseDocument aggregate cap and rejects individual or aggregate excess', () => {
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: {
        kind: 'complete-release-documents',
        sessionRevision: 1,
        actionId: 'rd_individual',
        requestId: 'ticket_1',
        documents: [{
          bytes: new Uint8Array(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES + 1),
        }],
      },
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
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion, data,
    })).not.toThrow();
    documents[documents.length - 1] = { bytes: new Uint8Array(aggregateLengths.at(-1)! + 1) };
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data,
    })).toThrow();
  });

  it('allowlists the React DTO and strips private-shaped additions recursively', () => {
    const decoded = decodeWorkshopPreviewWorkerResponse({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
      data: {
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
          projection: {
            ...emptyState.projection,
            privateCandidate: 'PRIVATE_CANDIDATE',
            graph: {
              ...emptyState.projection.graph,
              privateBody: 'PRIVATE_BODY',
            },
          },
        },
      },
    });

    const serialized = JSON.stringify(decoded);
    expect(serialized).not.toContain('PRIVATE_');
    expect(serialized).not.toContain('cardName');
    expect(serialized).not.toContain('localHash');
    expect(serialized).not.toContain('sourceName');
  });
});
