/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import { useDirectoryOrderPending } from './use-directory-sort';

// seed 的 null → uint32 生命周期由 useSyncExternalStore 的 server/client 快照
// 契约决定(纯客户端挂载会立即创建),这里固定该边界,只测本 hook 的排序门控。
vi.mock('@daoyuan/ui/use-document-shuffle-seed', () => ({
  useDocumentShuffleSeed: vi.fn<() => number | null>(),
}));

function mockSeed(seed: number | null) {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(seed);
}

describe('directory order pending', () => {
  it('reports the random order as pending until the document seed exists', () => {
    mockSeed(null);
    expect(renderHook(() => useDirectoryOrderPending('random')).result.current).toBe(true);

    mockSeed(0x0bad_c0de);
    expect(renderHook(() => useDirectoryOrderPending('random')).result.current).toBe(false);
  });

  it('never reports latest or downloads as pending, even without a seed', () => {
    mockSeed(null);
    expect(renderHook(() => useDirectoryOrderPending('latest')).result.current).toBe(false);
    expect(renderHook(() => useDirectoryOrderPending('downloads')).result.current).toBe(false);
  });
});
