import { describe, expect, it, vi } from 'vitest';
import { prefetchFullModalRoute } from './prefetch';

describe('prefetchFullModalRoute', () => {
  it('removes client-only query and hash state from canonical modal prefetches', () => {
    const prefetch = vi.fn();

    prefetchFullModalRoute({ prefetch }, '/v51/characters/%E6%9E%97?portrait=female&share=x#bio');

    expect(prefetch).toHaveBeenCalledWith('/v51/characters/%E6%9E%97', { kind: 'full' });
  });

  it('preserves source-owned background search while removing hidden modal hash state', () => {
    const prefetch = vi.fn();

    prefetchFullModalRoute({ prefetch }, '/modal/v51/characters/%E6%9E%97?q=%E7%8E%89#bio');

    expect(prefetch).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97?q=%E7%8E%89', { kind: 'full' });
  });
});
