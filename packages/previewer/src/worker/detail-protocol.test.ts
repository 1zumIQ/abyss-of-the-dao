import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  decodeWorkshopLocalPreviewDetailRequest,
  decodeWorkshopLocalPreviewDetailResponse,
  encodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  WorkshopLocalPreviewDetailMessageSchemaVersion,
} from './detail-protocol';
import { projectWorkshopWorkerException } from './worker-exception';

const PACKAGE_ID = 'dlc:daoyuan.detail_protocol';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function detail() {
  return {
    schemaVersion: 1 as const,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'yanked' as const,
    entry: {
      detailId: ENTRY_ID,
      entryId: ENTRY_ID,
      kind: 'regex' as const,
      title: '详情协议测试正则',
      actualContentStatus: 'modified-package-content' as const,
      proposedContentStatus: 'exact' as const,
      contentChangedFromActual: true,
      actualEnabled: true,
      proposedEnabled: true,
      defaultEnabled: false,
      switchChangedFromActual: false,
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED' as const,
        effect: 'warning' as const,
      }],
    },
    fields: [{
      fieldId: 'regex.replaceString' as const,
      label: '替换正文',
      actual: {
        status: 'value' as const,
        preview: '"local"',
        utf8Bytes: 7,
        truncated: false,
      },
      original: {
        status: 'value' as const,
        preview: '"original"',
        utf8Bytes: 10,
        truncated: false,
      },
      proposed: {
        status: 'value' as const,
        preview: '"original"',
        utf8Bytes: 10,
        truncated: false,
      },
      actualChangedFromOriginal: true,
      proposedChangedFromOriginal: false,
      proposedChangedFromActual: true,
      truncated: false,
    }],
    truncated: false,
    usage: { fields: 1, previewUtf8Bytes: 27 },
  };
}

function node() {
  return {
    nodeId: `package:${PACKAGE_ID}`,
    kind: 'package' as const,
    ownerId: PACKAGE_ID,
    label: { kind: 'named' as const, name: '详情协议测试包' },
    packageType: 'dlc' as const,
    versions: { installed: VERSION, next: VERSION },
    membership: { installed: true, next: true },
    hardPinned: false,
    hardExcluded: false,
    canPinVersion: true,
    canChangeMembership: true,
    required: false,
    runtimeStatus: { installed: 'enabled' as const, next: 'enabled' as const },
    editable: true,
    canResetSwitchDefaults: false,
    canRestoreAllOriginal: true,
    contentStatus: 'modified' as const,
    notice: { unusedAutomaticPackage: true, openingPresetCount: 2 },
    entries: [],
  };
}

describe('local preview selected-detail protocol', () => {
  it('accepts v3 and rejects frozen v1, v2 and future responses', () => {
    const data = {
      channel: 'local-preview-detail' as const,
      requestId: 'node_request_1',
      sessionRevision: 8,
      status: 'stale' as const,
    };
    const current = encodeWorkshopLocalPreviewDetailResponse(data);
    expect(current.schemaVersion).toBe(3);
    expect(decodeWorkshopLocalPreviewDetailResponse(current)).toEqual(data);
    for (const frozenVersion of [1, 2]) {
      expect(() => decodeFrozenBytes(
        { decode: decodeWorkshopLocalPreviewDetailResponse },
        `{
          "schemaVersion": ${frozenVersion},
          "data": {
            "channel": "local-preview-detail",
            "requestId": "node_request_1",
            "sessionRevision": 8,
            "status": "stale"
          }
        }`,
      )).toThrow();
    }
    expect(() => decodeWorkshopLocalPreviewDetailResponse({
      ...current,
      schemaVersion: 4,
    })).toThrow();
  });

  it('carries the Worker failure ID and exception text on an internal error', () => {
    const exception = new Error('Detail projection failed', { cause: new RangeError('Entry index out of range') });
    const data = {
      channel: 'local-preview-detail' as const,
      requestId: 'node_request_2',
      sessionRevision: 8,
      status: 'error' as const,
      code: 'INTERNAL' as const,
      failureId: '01890d57-02d8-4cc1-98a1-1234567890ab',
      exception: projectWorkshopWorkerException(exception),
    };
    const decoded = decodeWorkshopLocalPreviewDetailResponse(
      structuredClone(encodeWorkshopLocalPreviewDetailResponse(data)),
    );
    expect(decoded).toEqual(data);
    expect(decoded).toMatchObject({
      exception: { causes: [{ name: 'RangeError', message: 'Entry index out of range' }] },
    });
    // A v2 reply carried the cloned Error instead.
    expect(() => decodeWorkshopLocalPreviewDetailResponse({
      schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
      data: { ...data, exception },
    })).toThrow();
  });

  it('round-trips one ID-only request and one bounded response', () => {
    const request = {
      channel: 'local-preview-detail' as const,
      requestId: 'detail_request_1',
      sessionRevision: 7,
      kind: 'package-entry-content' as const,
      packageId: PACKAGE_ID,
      version: VERSION,
      entryId: ENTRY_ID,
    };
    expect(decodeWorkshopLocalPreviewDetailRequest(
      encodeWorkshopLocalPreviewDetailRequest(request),
    )).toEqual(request);

    const response = {
      channel: 'local-preview-detail' as const,
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'success' as const,
      result: {
        kind: 'package-entry-content' as const,
        detail: detail(),
      },
    };
    const encoded = encodeWorkshopLocalPreviewDetailResponse(response);
    expect(decodeWorkshopLocalPreviewDetailResponse(encoded)).toEqual(response);
  });

  it('returns only one selected node inventory', () => {
    const request = {
      channel: 'local-preview-detail' as const,
      requestId: 'node_request_1',
      sessionRevision: 8,
      kind: 'node' as const,
      nodeKind: 'package' as const,
      ownerId: PACKAGE_ID,
    };
    expect(decodeWorkshopLocalPreviewDetailRequest(
      encodeWorkshopLocalPreviewDetailRequest(request),
    )).toEqual(request);

    const response = {
      channel: 'local-preview-detail' as const,
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'success' as const,
      result: { kind: 'node' as const, node: node() },
    };
    const encoded = encodeWorkshopLocalPreviewDetailResponse(response);
    expect(decodeWorkshopLocalPreviewDetailResponse(encoded)).toEqual(response);
  });

  it('strips same-version additions without admitting private fields', () => {
    const decoded = decodeWorkshopLocalPreviewDetailResponse({
      schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
      ignoredEnvelopeField: true,
      data: {
        channel: 'local-preview-detail',
        requestId: 'detail_request_2',
        sessionRevision: 8,
        status: 'success',
        ignoredResponseField: true,
        result: {
          kind: 'package-entry-content',
          ignoredResultField: true,
          detail: {
            ...detail(),
            raw: { private: true },
            locator: 'forbidden',
            entry: {
              ...detail().entry,
              sourceIndex: 12,
            },
          },
        },
      },
    });

    expect(decoded).not.toHaveProperty('ignoredResponseField');
    expect(decoded.status).toBe('success');
    if (decoded.status !== 'success') throw new TypeError('Expected success');
    expect(decoded.result).not.toHaveProperty('ignoredResultField');
    expect(decoded.result.kind).toBe('package-entry-content');
    if (decoded.result.kind !== 'package-entry-content') {
      throw new TypeError('Expected package entry content');
    }
    expect(decoded.result.detail).not.toHaveProperty('raw');
    expect(decoded.result.detail).not.toHaveProperty('locator');
    expect(decoded.result.detail.entry).not.toHaveProperty('sourceIndex');
  });

  it('rejects old and future requests and future nested detail versions', () => {
    const data = {
      channel: 'local-preview-detail',
      requestId: 'detail_request_3',
      sessionRevision: 9,
      kind: 'node',
      nodeKind: 'package',
      ownerId: PACKAGE_ID,
    };
    expect(decodeWorkshopLocalPreviewDetailRequest({
      schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion, data,
    })).toEqual(data);
    for (const schemaVersion of [1, 2, 4]) {
      expect(() => decodeWorkshopLocalPreviewDetailRequest({ schemaVersion, data })).toThrow();
    }
    expect(() => decodeWorkshopLocalPreviewDetailResponse({
      schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
      data: {
        channel: 'local-preview-detail',
        requestId: 'detail_request_3',
        sessionRevision: 9,
        status: 'success',
        result: {
          kind: 'package-entry-content',
          detail: { ...detail(), schemaVersion: 2 },
        },
      },
    })).toThrow();
  });

  it('rejects invalid identifiers and overlong request IDs', () => {
    const encoded = encodeWorkshopLocalPreviewDetailRequest({
      channel: 'local-preview-detail',
      requestId: 'detail_request_4',
      sessionRevision: 10,
      kind: 'package-entry-content',
      packageId: PACKAGE_ID,
      version: VERSION,
      entryId: ENTRY_ID,
    });
    expect(() => decodeWorkshopLocalPreviewDetailRequest({
      ...encoded,
      data: { ...encoded.data, packageId: 'not-a-package' },
    })).toThrow();
    expect(() => decodeWorkshopLocalPreviewDetailRequest({
      ...encoded,
      data: { ...encoded.data, requestId: 'x'.repeat(129) },
    })).toThrow();
  });
});
