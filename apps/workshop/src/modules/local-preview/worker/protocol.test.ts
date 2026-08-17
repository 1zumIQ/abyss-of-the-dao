import { describe, expect, it } from 'vitest';
import {
  encodeWorkshopTavernSnapshotBytesV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
} from '@/modules/local-preview/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import {
  WorkshopPreviewWorkerMessageSchemaVersion,
  WorkshopPreviewWorkerMessageSchemaVersionV5,
  decodeWorkshopPreviewWorkerRequest,
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerViewStateSchemaV1,
  workshopPreviewWorkerViewStateSchemaV4,
} from './protocol';

const legacyEmptyState = workshopPreviewWorkerViewStateSchemaV1.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  installedReleases: [],
  packageIntents: [],
  locks: 0,
  exclusions: 0,
  undoDepth: 0,
  closure: null,
  transition: null,
});

const emptyState = workshopPreviewWorkerViewStateSchemaV4.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  installedReleases: [],
  packageIntents: [],
  locks: 0,
  exclusions: 0,
  undoDepth: 0,
  closure: null,
  transition: null,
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
    expect(decodeWorkshopPreviewWorkerRequest(request)).toEqual(request.data);
    expect(decodeWorkshopPreviewWorkerResponse(response)).toEqual(response.data);
    expect(() => workshopPreviewWorkerViewStateSchemaV4.parse({
      ...emptyState,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'checking',
      },
    })).toThrow();
  });

  it('preserves resolver stages and migrates legacy flat Worker codes', () => {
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

    expect(decodeWorkshopPreviewWorkerResponse({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersionV5,
      data: {
        kind: 'error',
        sessionRevision: 8,
        actionId: 'legacy_internal',
        code: 'INTERNAL',
      },
    })).toEqual({
      kind: 'error',
      sessionRevision: 8,
      actionId: 'legacy_internal',
      failure: { category: 'internal', code: 'INTERNAL', stage: null },
    });
  });

  it('carries a bounded Tavern snapshot without reverse character-card bytes', () => {
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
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

  it('strips same-version additions and fails closed for future versions', () => {
    const decoded = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: 4,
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
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion + 1,
      data: decoded,
    })).toThrow();
    expect(() => decodeWorkshopPreviewWorkerResponse({
      schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion + 1,
      data: {
        kind: 'snapshot-expired',
        state: emptyState,
      },
    })).toThrow();
  });

  it('migrates V1 messages and adds only an empty projection', () => {
    const request = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: 1,
      data: {
        kind: 'import-card',
        sessionRevision: 7,
        actionId: 'legacy_request',
        cardBytes: new Uint8Array([1]),
      },
    });
    const response = decodeWorkshopPreviewWorkerResponse({
      schemaVersion: 1,
      data: {
        kind: 'state',
        sessionRevision: 7,
        actionId: 'legacy_request',
        state: {
          ...legacyEmptyState,
          card: {
            status: 'generic',
            coverage: 'partial',
            coreVersion: null,
            managedEntries: {
              exact: 0,
              modified: 0,
              unverified: 0,
              ambiguous: 0,
              unmatched: 0,
            },
            diagnostics: [],
          },
        },
      },
    });

    expect(request).toMatchObject({ kind: 'import-card', sessionRevision: 7 });
    expect(response).toMatchObject({
      kind: 'state',
      state: { projection: { kind: 'empty' } },
    });
    if (response.kind !== 'state') throw new TypeError('Expected state response');
    expect(response.state.projection.graph.nodes).toEqual([]);
    expect(encodeWorkshopPreviewWorkerResponse(response).schemaVersion)
      .toBe(WorkshopPreviewWorkerMessageSchemaVersion);
  });

  it('migrates V2 messages without widening their action contract', () => {
    const request = decodeWorkshopPreviewWorkerRequest({
      schemaVersion: 2,
      data: {
        kind: 'undo',
        sessionRevision: 8,
        actionId: 'legacy_v2',
      },
    });
    const response = decodeWorkshopPreviewWorkerResponse({
      schemaVersion: 2,
      data: {
        kind: 'state',
        sessionRevision: 8,
        actionId: 'legacy_v2',
        state: emptyState,
      },
    });

    expect(request).toEqual({
      kind: 'undo',
      sessionRevision: 8,
      actionId: 'legacy_v2',
    });
    expect(response).toMatchObject({ kind: 'state', state: emptyState });
    expect(encodeWorkshopPreviewWorkerRequest(request).schemaVersion)
      .toBe(WorkshopPreviewWorkerMessageSchemaVersion);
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
          kind: 'set-node-enabled',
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
      schemaVersion: 3,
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

  it('round-trips V4 repair actions and final verdicts', () => {
    const request = encodeWorkshopPreviewWorkerRequest({
      kind: 'repair',
      sessionRevision: 10,
      actionId: 'repair_dependencies',
    });
    const state = workshopPreviewWorkerViewStateSchemaV4.parse({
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
          title: '预览检查已完成',
          description: '当前未发现需要处理的问题。',
          accessibleText: '预览检查已完成。当前未发现需要处理的问题。',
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
      schemaVersion: 1,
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
        schemaVersion: 1,
        data: {
          ...value,
          sessionRevision: index + 1,
          actionId: `oversized_${index}`,
        },
      })).toThrow();
    }
  });

  it('rejects an oversized individual or aggregate ReleaseDocument plan', () => {
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: 1,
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

    const aggregateLengths = [
      RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
      RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
        - (2 * RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) + 1,
    ];
    expect(() => decodeWorkshopPreviewWorkerRequest({
      schemaVersion: 1,
      data: {
        kind: 'complete-release-documents',
        sessionRevision: 2,
        actionId: 'rd_aggregate',
        requestId: 'ticket_2',
        documents: aggregateLengths.map((length) => ({
          bytes: new Uint8Array(length),
        })),
      },
    })).toThrow();
  });

  it('allowlists the React DTO and strips private-shaped additions recursively', () => {
    const decoded = decodeWorkshopPreviewWorkerResponse({
      schemaVersion: 3,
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
            coverage: 'partial',
            coreVersion: null,
            managedEntries: {
              exact: 0,
              modified: 0,
              unverified: 0,
              ambiguous: 0,
              unmatched: 0,
            },
            diagnostics: [],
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
