/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import { useDirectoryOrderPending } from './use-directory-sort';

// useSyncExternalStore server/client snapshot semantics own the seed null-to-uint32 lifecycle.
// Pure client mounts create it immediately; pin this boundary to test only the hook decision.
vi.mock('@daoyuan/ui/use-document-shuffle-seed', () => ({
  useDocumentShuffleSeed: vi.fn<() => number | null>(),
}));

function mockSeed(seed: number | null) {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(seed);
}

describe('directory order pending', () => {
  it('is pending without a document seed, regardless of the requested sort', () => {
    mockSeed(null);
    expect(renderHook(() => useDirectoryOrderPending()).result.current).toBe(true);
  });

  it('is settled once the document seed exists', () => {
    mockSeed(0x0bad_c0de);
    expect(renderHook(() => useDirectoryOrderPending()).result.current).toBe(false);
  });
});
