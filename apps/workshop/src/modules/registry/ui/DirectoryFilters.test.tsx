/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { describe, expect, it, vi } from 'vitest';

import { DirectoryFilters } from './DirectoryFilters';

describe('DirectoryFilters client URL state', () => {
  it('submits the native search form into the URL query keys', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter onUrlUpdate={onUrlUpdate}>
        <DirectoryFilters />
      </NuqsTestingAdapter>,
    );

    const form = screen.getByRole('search');
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' }))
      .toHaveValue('');
    fireEvent.change(
      screen.getByRole('searchbox', { name: '搜索公开内容' }),
      { target: { value: '角色卡' } },
    );
    fireEvent.change(screen.getByRole('combobox', { name: '内容类型' }), {
      target: { value: 'mod' },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      const lastUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as
        | { searchParams: URLSearchParams }
        | undefined;
      expect(lastUpdate?.searchParams.get('query')).toBe('角色卡');
      expect(lastUpdate?.searchParams.get('type')).toBe('mod');
    });
  });

  it('clears both filter keys from the URL', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter
        searchParams="?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod"
        onUrlUpdate={onUrlUpdate}
      >
        <DirectoryFilters />
      </NuqsTestingAdapter>,
    );

    fireEvent.click(screen.getByRole('button', { name: '清除' }));

    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '',
      });
    });
  });
});
