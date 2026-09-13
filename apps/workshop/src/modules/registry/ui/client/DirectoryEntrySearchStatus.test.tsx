/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DirectoryEntrySearchStatus } from './DirectoryEntrySearchStatus';

describe('DirectoryEntrySearchStatus', () => {
  it('shows progress while searching, offers failure retry, and disappears on completion', () => {
    const retry = vi.fn();
    const search = { loading: true, retrying: false, checked: 2, total: 9, failed: 0, retry };
    const view = render(<DirectoryEntrySearchStatus search={search} />);
    expect(screen.getByRole('progressbar', { name: '条目检索进度' })).toHaveAttribute('value', '2');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    view.rerender(<DirectoryEntrySearchStatus search={{ ...search, loading: false, checked: 9, failed: 1 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('部分条目');
    fireEvent.click(screen.getByRole('button', { name: '重试失败项' }));
    expect(retry).toHaveBeenCalledOnce();

    view.rerender(<DirectoryEntrySearchStatus search={{ ...search, retrying: true, checked: 9, failed: 1 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('正在重试');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    view.rerender(<DirectoryEntrySearchStatus search={{ ...search, loading: false, checked: 9 }} />);
    expect(screen.queryByRole('region', { name: '条目搜索状态' })).not.toBeInTheDocument();
  });
});
