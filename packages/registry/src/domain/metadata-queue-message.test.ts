import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  registryMetadataQueueMessageCodec,
  registryMetadataQueueMessageSchemaV1,
} from './metadata-queue-message';

const REQUEST_ID = '018f0000-0000-7000-8000-000000000001';

describe('Registry metadata Queue message', () => {
  it.each([
    { kind: 'request_committed', requestId: REQUEST_ID },
    { kind: 'card_manifest_reconciliation' },
    { kind: 'scheduled_reconciliation' },
    { kind: 'continuation' },
  ] as const)('round-trips the current $kind message', (data) => {
    const encoded = registryMetadataQueueMessageCodec.encode(data);

    expect(registryMetadataQueueMessageSchemaV1.parse(encoded)).toEqual(encoded);
    expect(registryMetadataQueueMessageCodec.decode(encoded).data).toEqual(data);
  });

  it('reads the shipped wake-up message bytes frozen at the release reader', () => {
    // Frozen bytes of the e693288 metadata Queue wake-up producers.
    expect(decodeFrozenBytes(
      registryMetadataQueueMessageCodec,
      '{"schemaVersion":1,"data":{"kind":"request_committed","requestId":"018f0000-0000-7000-8000-000000000001"}}',
    ).data).toEqual({ kind: 'request_committed', requestId: REQUEST_ID });
    expect(decodeFrozenBytes(
      registryMetadataQueueMessageCodec,
      '{"schemaVersion":1,"data":{"kind":"continuation"}}',
    ).data).toEqual({ kind: 'continuation' });
  });

  it('rejects unknown versions, kinds, fields, and non-v7 request IDs', () => {
    expect(registryMetadataQueueMessageCodec.safeDecode({
      schemaVersion: 2,
      data: { kind: 'continuation' },
    }).success).toBe(false);
    expect(registryMetadataQueueMessageCodec.safeDecode({
      schemaVersion: 1,
      data: { kind: 'legacy_poll' },
    }).success).toBe(false);
    expect(registryMetadataQueueMessageCodec.safeDecode({
      schemaVersion: 1,
      data: { kind: 'continuation', requestId: REQUEST_ID },
    }).success).toBe(false);
    expect(registryMetadataQueueMessageCodec.safeDecode({
      schemaVersion: 1,
      data: { kind: 'request_committed', requestId: crypto.randomUUID() },
    }).success).toBe(false);
  });
});
