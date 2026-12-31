import { useEffect } from 'react';
import { preloadMarkdownRenderer } from '@daoyuan/term-popover/markdown/preload';

/**
 * A stored body cannot mark a reader's search, so the browser draws it again.
 * A list being searched has the renderer ready, and the entry opened from it
 * shows its marks at once.
 */
export function usePreloadSearchMarks(isSearching: boolean): void {
  useEffect(() => {
    if (isSearching) void preloadMarkdownRenderer();
  }, [isSearching]);
}
