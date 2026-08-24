import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createRegistryLosslessCanonicalWireSchema,
} from './workshop-registry-authority';

describe('Workshop Registry lossless canonical wire schema', () => {
  it('preserves domain issue paths', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.object({
      payload: z.object({ value: z.string().min(2) }),
    }));

    const result = schema.safeParse({ payload: { value: '' } });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['payload', 'value'] }),
    ]);
  });

  it('rejects members stripped by the domain schema', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.object({
      value: z.string(),
    }));

    const result = schema.safeParse({ value: 'kept', untrusted: true });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: [],
        message: 'Registry wire decoding must preserve every JSON member',
      }),
    ]);
  });

  it('applies canonical byte limits to UTF-8 bytes', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.string(), {
      maxCanonicalByteLength: 4,
    });

    const result = schema.safeParse('道');

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: [],
        message: 'Registry canonical JSON exceeds 4 bytes',
      }),
    ]);
  });

  it('rejects non-data properties without invoking them', () => {
    let getterCalled = false;
    const input = {} as Record<string, unknown>;
    Object.defineProperty(input, 'value', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 'unsafe';
      },
    });
    const schema = createRegistryLosslessCanonicalWireSchema(z.object({
      value: z.string(),
    }));

    expect(schema.safeParse(input).success).toBe(false);
    expect(getterCalled).toBe(false);
  });
});
