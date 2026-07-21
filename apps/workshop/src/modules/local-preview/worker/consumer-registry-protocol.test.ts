import { describe, expect, it } from 'vitest';

import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
} from '@/modules/registry/domain';

import {
  decodeWorkshopConsumerRegistryRequest,
  decodeWorkshopConsumerRegistryResponse,
  encodeWorkshopConsumerRegistryRequest,
  encodeWorkshopConsumerRegistryResponse,
} from './consumer-registry-protocol';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.fixture`;

describe('Workshop consumer Registry Worker protocol', () => {
  it.each([
    {
      kind: 'directory' as const,
      query: packageListQueryCodec.encode({
        query: null,
        type: 'all',
        cursor: null,
        limit: 30,
      }),
    },
    {
      kind: 'publisher' as const,
      publisherId,
      query: publisherPackageListQueryCodec.encode({
        query: null,
        cursor: null,
        limit: 30,
      }),
    },
    { kind: 'latest-package' as const, packageId },
    {
      kind: 'exact-release' as const,
      packageId,
      version: '1.0.0',
    },
  ])('round-trips the $kind request on its independent V1 channel', (query) => {
    const request = {
      channel: 'consumer-registry' as const,
      requestId: `request_${query.kind.replaceAll('-', '_')}`,
      query,
    };

    expect(decodeWorkshopConsumerRegistryRequest(
      encodeWorkshopConsumerRegistryRequest(request),
    )).toEqual(request);
  });

  it('strips additive current-version fields and rejects a future version', () => {
    const envelope = encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId: 'request_1',
      query: { kind: 'latest-package', packageId },
    });

    expect(decodeWorkshopConsumerRegistryRequest({
      ...envelope,
      additive: true,
      data: { ...envelope.data, additive: true },
    })).toEqual(envelope.data);
    expect(() => decodeWorkshopConsumerRegistryRequest({
      ...envelope,
      schemaVersion: 2,
    })).toThrow();
  });

  it.each(['publisher', 'package', 'release'] as const)(
    'round-trips bounded %s not-found recovery without a partial projection',
    (resource) => {
      const result = { kind: 'not-found' as const, resource };
      const response = {
        channel: 'consumer-registry' as const,
        requestId: 'request_not_found',
        status: 'success' as const,
        result,
      };

      expect(decodeWorkshopConsumerRegistryResponse(
        encodeWorkshopConsumerRegistryResponse(response),
      )).toEqual(response);
    },
  );

  it('bounds raw route identifiers while leaving identity parsing to the Index query', () => {
    expect(() => encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId: 'request_raw_route',
      query: { kind: 'latest-package', packageId: 'not a package id' },
    })).not.toThrow();
    expect(() => encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId: 'request_oversized_package',
      query: { kind: 'latest-package', packageId: 'a'.repeat(513) },
    })).toThrow();
    expect(() => encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId: 'request_oversized_publisher',
      query: {
        kind: 'publisher',
        publisherId: 'a'.repeat(513),
        query: publisherPackageListQueryCodec.encode({
          query: null,
          cursor: null,
          limit: 30,
        }),
      },
    })).toThrow();
  });

  it('rejects malformed request IDs and future responses', () => {
    expect(() => encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId: 'contains spaces',
      query: { kind: 'latest-package', packageId },
    })).toThrow();

    const response = encodeWorkshopConsumerRegistryResponse({
      channel: 'consumer-registry',
      requestId: 'request_1',
      status: 'error',
      code: 'REGISTRY_NOT_READY',
    });
    expect(() => decodeWorkshopConsumerRegistryResponse({
      ...response,
      schemaVersion: 2,
    })).toThrow();
  });
});
