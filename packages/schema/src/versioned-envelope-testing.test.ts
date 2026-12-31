import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  decodeFrozenBytes,
  safeDecodeFrozenBytes,
} from '@daoyuan/schema/versioned-envelope-testing';

const codec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: z.object({ kept: z.string() }),
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    z.object({ schemaVersion: z.literal(1), data: z.object({ kept: z.string() }) }),
    z.object({ schemaVersion: z.literal(2), data: z.object({ kept: z.string() }) }),
  ]),
  migrate: (persisted) => persisted.data,
});

describe('frozen-byte fixture reader', () => {
  it('decodes a fixed JSON string through the codec', () => {
    expect(decodeFrozenBytes(codec, '{"schemaVersion":1,"data":{"kept":"shipped"}}')).toEqual({
      schemaVersion: 2,
      data: { kept: 'shipped' },
    });
    expect(decodeFrozenBytes(codec, '{"schemaVersion":2,"data":{"kept":"current"}}')).toEqual({
      schemaVersion: 2,
      data: { kept: 'current' },
    });
  });

  it('reports rejected frozen bytes without throwing', () => {
    expect(safeDecodeFrozenBytes(codec, '{"schemaVersion":3,"data":{"kept":"future"}}').success)
      .toBe(false);
    expect(safeDecodeFrozenBytes(codec, '{"schemaVersion":1,"data":{"kept":"shipped"}}')).toEqual({
      success: true,
      data: { schemaVersion: 2, data: { kept: 'shipped' } },
    });
  });
});
