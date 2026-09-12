/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DirectoryFilters } from './DirectoryFilters';

function defaultQuery() {
  return {
    query: null,
    type: 'all' as const,
    tag: null,
    cursor: null,
    limit: 30,
  };
}

describe('DirectoryFilters', () => {
  it('selects types and topics through the owning page state', () => {
    const setQuery = vi.fn();
    const setType = vi.fn();
    const setTag = vi.fn();
    render(
      <DirectoryFilters
        query={defaultQuery()}
        setQuery={setQuery}
        setTag={setTag}
        setType={setType}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: '社区 MOD' }));
    fireEvent.click(screen.getByRole('radio', { name: '剧情' }));

    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenCalledWith('story');
  });

  it('clears both filter keys from the owning page state', () => {
    const setQuery = vi.fn();
    const setType = vi.fn();
    const setTag = vi.fn();
    render(
      <DirectoryFilters
        query={{
          ...defaultQuery(),
          query: '角色卡',
          type: 'mod',
          tag: 'character',
        }}
        setQuery={setQuery}
        setTag={setTag}
        setType={setType}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));

    expect(setQuery).toHaveBeenCalledWith(null);
    expect(setType).toHaveBeenCalledWith('all');
    expect(setTag).toHaveBeenCalledWith(null);
  });
});
