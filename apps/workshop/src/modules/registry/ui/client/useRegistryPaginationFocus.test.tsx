/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useRegistryPaginationFocus } from './useRegistryPaginationFocus';

function PaginationHarness({
  currentPath,
  ready = true,
}: {
  currentPath: string;
  ready?: boolean;
}) {
  const pagination = useRegistryPaginationFocus({
    announcement: '下一页 12 项结果已加载',
    currentPath,
    ready,
    targetId: 'directory-results',
  });
  return (
    <div onClickCapture={pagination.onClickCapture}>
      <h2 id="directory-results" tabIndex={-1}>筛选结果</h2>
      <a
        data-registry-pagination-next=""
        href="/workshop?cursor=next"
        onClick={(event) => event.preventDefault()}
      >
        下一页
      </a>
      <span aria-live="polite">{pagination.liveMessage}</span>
    </div>
  );
}

describe('useRegistryPaginationFocus', () => {
  it('hands focus to the arriving result heading and announces its count', async () => {
    window.history.replaceState({}, '', '/workshop');
    const view = render(<PaginationHarness currentPath="/workshop" />);
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));

    window.history.replaceState({}, '', '/workshop?cursor=next');
    view.rerender(<PaginationHarness currentPath="/workshop?cursor=next" />);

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
    const view = render(<PaginationHarness currentPath="/workshop" />);
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    view.rerender(
      <PaginationHarness currentPath="/workshop?cursor=next" ready={false} />,
    );
    expect(screen.getByRole('heading', { name: '筛选结果' })).not.toHaveFocus();

    view.rerender(
      <PaginationHarness currentPath="/workshop?cursor=next" ready />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '筛选结果' })).toHaveFocus();
    });
  });
});
