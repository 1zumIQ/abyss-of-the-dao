import { describe, expect, it } from 'vitest';

import {
  consumerReleaseContentCodec,
  consumerReleaseStyleDetailPageCodec,
  consumerReleaseStylePageCodec,
} from '@/modules/registry/domain';

import {
  decodeWorkshopConsumerReleaseContentRequest,
  decodeWorkshopConsumerReleaseContentResponse,
  encodeWorkshopConsumerReleaseContentRequest,
  encodeWorkshopConsumerReleaseContentResponse,
} from './consumer-release-content-protocol';

const packageId = 'dlc:daoyuan.lazy_content';
const version = '1.0.0';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const stylePath = 'assets/private.css';

const overview = consumerReleaseContentCodec.encode({
  packageId,
  version,
  availability: 'available',
  readme: {
    preview: null,
    totalByteLength: 0,
    truncated: false,
    allowedImageUrls: [],
  },
  entries: {
    items: [{
      entryId,
      kind: 'regex',
      ordinal: 0,
      defaultEnabled: true,
    }],
    totalCount: 1,
    truncated: false,
  },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: {
    dependencies: [],
    conflicts: [],
    totalCount: 0,
    truncated: false,
  },
});

describe('consumer ReleaseDocument Worker protocol', () => {
  it('round-trips open, complete, query, cancel and bounded results', () => {
    const requests = [
      {
        channel: 'consumer-release-content' as const,
        requestId: 'open_1',
        kind: 'open' as const,
        packageId,
        version,
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'open_1',
        kind: 'complete' as const,
        continuationId: 'rd_1',
        bytes: new Uint8Array([1, 2, 3]),
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'query_1',
        kind: 'query' as const,
        packageId,
        version,
        view: { kind: 'entry-detail' as const, entryId, offset: 0 },
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'styles_1',
        kind: 'query' as const,
        packageId,
        version,
        view: { kind: 'styles' as const, offset: 0 },
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'style_detail_1',
        kind: 'query' as const,
        packageId,
        version,
        view: { kind: 'style-detail' as const, path: stylePath, offset: 0 },
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'open_1',
        kind: 'cancel' as const,
      },
    ];
    for (const request of requests) {
      expect(decodeWorkshopConsumerReleaseContentRequest(
        encodeWorkshopConsumerReleaseContentRequest(request),
      )).toEqual(request);
    }

    const responses = [
      {
        channel: 'consumer-release-content' as const,
        requestId: 'open_1',
        status: 'success' as const,
        result: { kind: 'overview' as const, projection: overview },
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'styles_1',
        status: 'success' as const,
        result: {
          kind: 'styles' as const,
          projection: consumerReleaseStylePageCodec.encode({
            packageId,
            version,
            offset: 0,
            items: [{ path: stylePath, ordinal: 0, byteLength: 21 }],
            totalCount: 1,
            nextOffset: null,
          }),
        },
      },
      {
        channel: 'consumer-release-content' as const,
        requestId: 'style_detail_1',
        status: 'success' as const,
        result: {
          kind: 'style-detail' as const,
          projection: consumerReleaseStyleDetailPageCodec.encode({
            packageId,
            version,
            path: stylePath,
            page: {
              offset: 0,
              source: ':root { color: red; }',
              totalLength: 21,
              totalByteLength: 21,
              nextOffset: null,
            },
          }),
        },
      },
    ];
    for (const response of responses) {
      expect(decodeWorkshopConsumerReleaseContentResponse(
        encodeWorkshopConsumerReleaseContentResponse(response),
      )).toEqual(response);
    }
  });

  it('strips same-version additions and rejects future versions and oversized bytes', () => {
    expect(decodeWorkshopConsumerReleaseContentRequest({
      schemaVersion: 1,
      optionalEnvelopeField: true,
      data: {
        channel: 'consumer-release-content',
        requestId: 'query_1',
        kind: 'query',
        packageId,
        version,
        optionalRequestField: true,
        view: { kind: 'entries', offset: 0, optionalViewField: true },
      },
    })).toEqual({
      channel: 'consumer-release-content',
      requestId: 'query_1',
      kind: 'query',
      packageId,
      version,
      view: { kind: 'entries', offset: 0 },
    });
    expect(() => decodeWorkshopConsumerReleaseContentRequest({
      schemaVersion: 2,
      data: {
        channel: 'consumer-release-content',
        requestId: 'query_1',
        kind: 'cancel',
      },
    })).toThrow();
    expect(() => decodeWorkshopConsumerReleaseContentRequest({
      schemaVersion: 1,
      data: {
        channel: 'consumer-release-content',
        requestId: 'open_1',
        kind: 'complete',
        continuationId: 'rd_1',
        bytes: new Uint8Array(12 * 1024 * 1024 + 1),
      },
    })).toThrow();
  });

  it('keeps the React-facing result free of document and install locators', () => {
    const response = decodeWorkshopConsumerReleaseContentResponse({
      schemaVersion: 1,
      data: {
        channel: 'consumer-release-content',
        requestId: 'open_1',
        status: 'success',
        result: { kind: 'overview', projection: overview },
      },
    });
    if (response.status !== 'success') {
      throw new TypeError('Expected consumer content success');
    }
    const serialized = JSON.stringify(response.result);
    expect(serialized).not.toContain('pathname');
    expect(serialized).not.toContain('releaseDocument');
    expect(serialized).not.toContain('downloadUrl');
    expect(serialized).not.toContain('rawUrl');
    expect(serialized).not.toContain('"url"');
  });
});
