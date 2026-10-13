import { describe, expect, it } from 'vitest';

import {
  decodeWorkshopLocalPreviewDetailRequest,
  decodeWorkshopLocalPreviewDetailResponse,
  encodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
} from './local-preview-detail-protocol';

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
    title: '详情协议测试包',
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
    notice: null,
    entries: [],
  };
}

describe('local preview selected-detail protocol', () => {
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
    expect(decodeWorkshopLocalPreviewDetailResponse(
      encodeWorkshopLocalPreviewDetailResponse(response),
    )).toEqual(response);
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
    expect(decodeWorkshopLocalPreviewDetailResponse(
      encodeWorkshopLocalPreviewDetailResponse(response),
    )).toEqual(response);
  });

  it('strips same-version additions without admitting private fields', () => {
    const decoded = decodeWorkshopLocalPreviewDetailResponse({
      schemaVersion: 1,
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

  it('fails closed on old, future outer, and future nested versions', () => {
    const data = {
      channel: 'local-preview-detail',
      requestId: 'detail_request_3',
      sessionRevision: 9,
      kind: 'node',
      nodeKind: 'package',
      ownerId: PACKAGE_ID,
    };
    expect(() => decodeWorkshopLocalPreviewDetailRequest({
      schemaVersion: 2,
      data,
    })).toThrow();
    expect(() => decodeWorkshopLocalPreviewDetailRequest({
      schemaVersion: 3,
      data,
    })).toThrow();
    expect(() => decodeWorkshopLocalPreviewDetailResponse({
      schemaVersion: 1,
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
