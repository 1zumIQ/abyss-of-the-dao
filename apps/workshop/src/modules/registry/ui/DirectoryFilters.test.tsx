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
  it('submits the native search form into the owning page state', () => {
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

    const form = screen.getByRole('search');
    fireEvent.change(
      screen.getByRole('searchbox', { name: '搜索公开内容' }),
      { target: { value: '角色卡' } },
    );
    fireEvent.change(screen.getByRole('combobox', { name: '内容类型' }), {
      target: { value: 'mod' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: '主题标签' }), {
      target: { value: 'story' },
    });
    fireEvent.submit(form);

    expect(setQuery).toHaveBeenCalledWith('角色卡');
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

    fireEvent.click(screen.getByRole('button', { name: '清除' }));

    expect(setQuery).toHaveBeenCalledWith(null);
    expect(setType).toHaveBeenCalledWith('all');
    expect(setTag).toHaveBeenCalledWith(null);
  });
});
