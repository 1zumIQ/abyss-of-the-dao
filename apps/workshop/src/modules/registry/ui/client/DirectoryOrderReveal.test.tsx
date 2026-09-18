/** @vitest-environment jsdom */

import { act, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DirectoryOrderReveal } from './DirectoryOrderReveal';

function renderReveal(orderPending: boolean) {
  return render(
    <DirectoryOrderReveal orderPending={orderPending}>
      <div>grid content</div>
    </DirectoryOrderReveal>,
  );
}

describe('directory order reveal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides the grid behind the skeleton while the order is pending', () => {
    renderReveal(true);

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });

  it('reveals the grid when the order resolves and drops the skeleton after the window', () => {
    const view = renderReveal(true);

    view.rerender(
      <DirectoryOrderReveal orderPending={false}>
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );

    expect(screen.getByText('grid content')).toBeVisible();
    // 揭示期间骨架处于退出状态(aria-hidden),用它的 sr-only 文本定位。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();

    // Settled 之后重渲染不再回放骨架。
    view.rerender(
      <DirectoryOrderReveal orderPending={false}>
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
  });

  it('skips the skeleton entirely on pure client mounts with the seed already present', () => {
    renderReveal(false);

    expect(screen.getByText('grid content')).toBeVisible();
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
  });

  it('re-enters the skeleton when the wait returns and reveals again when it clears', () => {
    const view = renderReveal(false);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // 第二次等待(下载量读取、完整目录续读):骨架重现,网格重新隐藏。
    view.rerender(
      <DirectoryOrderReveal orderPending label="正在读取下载量…">
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('正在读取下载量…')).toBeInTheDocument();
    expect(screen.getByText('grid content')).not.toBeVisible();

    // 解除后走同一次揭示:网格可见、骨架退出,窗口结束卸载。
    view.rerender(
      <DirectoryOrderReveal orderPending={false} label="正在读取下载量…">
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.getByText('grid content')).toBeVisible();
    expect(screen.getByText('正在读取下载量…')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();
  });

  it('restarts the reveal cleanly when the wait returns mid-window', () => {
    const view = renderReveal(true);
    view.rerender(
      <DirectoryOrderReveal orderPending={false}>
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.getByText('grid content')).toBeVisible();

    // 窗口内再次等待:网格重新隐藏、骨架回到 pending 态(不再处于退出中)。
    view.rerender(
      <DirectoryOrderReveal orderPending label="正在读取下载量…">
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();

    // 解除后计时器重新开始,窗口结束才卸载骨架。
    view.rerender(
      <DirectoryOrderReveal orderPending={false}>
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );
    expect(screen.getByText('grid content')).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(899);
    });
    // 窗口内骨架处于退出状态(aria-hidden),用它的 sr-only 文本定位。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
  });

  it('ships the skeleton and a hidden grid in the SSR markup', () => {
    const markup = renderToStaticMarkup(
      <DirectoryOrderReveal orderPending>
        <div>grid content</div>
      </DirectoryOrderReveal>,
    );

    expect(markup).toContain('hidden');
    expect(markup).toContain('c-directory-order__skeleton');
    expect(markup).toContain('正在整理目录内容');
  });
});
