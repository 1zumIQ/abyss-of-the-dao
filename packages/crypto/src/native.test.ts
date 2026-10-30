// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasNativeSubtleCrypto, nativeSubtle, supportsNativeCrypto } from '@daoyuan/crypto/native';

afterEach(() => { vi.unstubAllGlobals(); });

describe('native crypto capability', () => {
  it('reports the runtime SubtleCrypto regardless of the available fallback', () => {
    expect(hasNativeSubtleCrypto()).toBe(true);
    expect(hasNativeSubtleCrypto({})).toBe(false);
    expect(hasNativeSubtleCrypto({ crypto: { getRandomValues: crypto.getRandomValues.bind(crypto) } as Crypto })).toBe(false);
    vi.stubGlobal('crypto', undefined);
    expect(hasNativeSubtleCrypto()).toBe(false);
  });

  it('requires every requested method', () => {
    expect(supportsNativeCrypto({ subtle: ['digest', 'sign'], random: ['randomUUID'] })).toBe(true);
    expect(nativeSubtle('digest')).toBe(crypto.subtle);
    vi.stubGlobal('crypto', { subtle: { digest: () => undefined }, getRandomValues: () => undefined });
    expect(nativeSubtle('sign')).toBeUndefined();
    expect(supportsNativeCrypto({ subtle: ['digest'] })).toBe(true);
    expect(supportsNativeCrypto({ subtle: ['digest', 'sign'] })).toBe(false);
    expect(supportsNativeCrypto({ subtle: ['digest'], random: ['randomUUID'] })).toBe(false);
  });
});
