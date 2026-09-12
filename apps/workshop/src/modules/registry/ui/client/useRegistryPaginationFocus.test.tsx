/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useRegistryPaginationFocus } from './useRegistryPaginationFocus';

function PaginationHarness({
  currentPath,
  onSelectPage = vi.fn(),
  ready = true,
}: {
  currentPath: string;
  onSelectPage?: (cursor: string | null) => void;
  ready?: boolean;
}) {
  const pagination = useRegistryPaginationFocus({
    announcement: '下一页 12 项结果已加载',
    currentPath,
    onSelectPage,
    ready,
    targetId: 'directory-results',
  });
  return (
    <div onClickCapture={pagination.onClickCapture}>
      <h2 id="directory-results" tabIndex={-1}>筛选结果</h2>
      <a data-registry-pagination-next="" href="/workshop?cursor=next">
        下一页
      </a>
      <span aria-live="polite">{pagination.liveMessage}</span>
    </div>
  );
}

describe('useRegistryPaginationFocus', () => {
  it('advances client-side and hands focus to the arriving result heading', async () => {
    window.history.replaceState({}, '', '/workshop');
    const onSelectPage = vi.fn();
    const view = render(
      <PaginationHarness currentPath="/workshop" onSelectPage={onSelectPage} />,
    );

    fireEvent.click(screen.getByRole('link', { name: '下一页' }));

    expect(onSelectPage).toHaveBeenCalledWith('next');
    expect(window.location.search).toBe('');

    view.rerender(
      <PaginationHarness
        currentPath="/workshop?cursor=next"
        onSelectPage={onSelectPage}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '筛选结果' })).toHaveFocus();
    });
    expect(screen.getByText('下一页 12 项结果已加载')).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });

  it('waits for registry data before consuming the expected route', async () => {
    window.history.replaceState({}, '', '/workshop');
    const onSelectPage = vi.fn();
    const view = render(
      <PaginationHarness currentPath="/workshop" onSelectPage={onSelectPage} />,
    );
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    view.rerender(
      <PaginationHarness
        currentPath="/workshop?cursor=next"
        onSelectPage={onSelectPage}
        ready={false}
      />,
    );
    expect(screen.getByRole('heading', { name: '筛选结果' })).not.toHaveFocus();

    view.rerender(
      <PaginationHarness
        currentPath="/workshop?cursor=next"
        onSelectPage={onSelectPage}
        ready
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '筛选结果' })).toHaveFocus();
    });
  });

  it('leaves modifier and non-left clicks on the native anchor', () => {
    const onSelectPage = vi.fn();
    render(<PaginationHarness currentPath="/workshop" onSelectPage={onSelectPage} />);

    fireEvent.click(screen.getByRole('link', { name: '下一页' }), {
      button: 0,
      metaKey: true,
    });
    expect(onSelectPage).not.toHaveBeenCalled();
  });
});
