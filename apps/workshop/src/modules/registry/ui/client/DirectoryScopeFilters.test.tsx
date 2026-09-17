/** @vitest-environment jsdom */

import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, fireEvent, within, act } from '@testing-library/react';
import { DirectoryScopeFilters, useDirectoryScope } from './DirectoryScopeFilters';

describe('DirectoryScopeFilters', () => {
  it('exposes both scopes as radios next to the disabled favorites placeholder', () => {
    render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    const group = screen.getByRole('radiogroup', { name: '目录范围' });
    expect(within(group).getByRole('radio', { name: '全部类型' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: '已安装' })).not.toBeChecked();

    const favorites = within(group).getByRole('radio', { name: '已收藏' });
    expect(favorites).toBeDisabled();
    expect(favorites).toHaveAttribute('title', '收藏功能暂未开放');

    expect(within(group).getByRole('radiogroup', { name: '已安装范围' })).toBeInTheDocument();
  });

  it('reports the selected scope and marks it checked', () => {
    const onScopeChange = vi.fn();
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.click(screen.getByRole('radio', { name: '已安装' }));
    expect(onScopeChange).toHaveBeenCalledWith('installed');

    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={onScopeChange} />);
    expect(screen.getByRole('radio', { name: '已安装' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '全部类型' })).not.toBeChecked();
  });

  it('moves the scope selection with arrow keys', () => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.keyDown(screen.getByRole('radio', { name: '全部类型' }), { key: 'ArrowRight' });
    expect(onScopeChange).toHaveBeenCalledWith('installed');
  });

  it('parks the caret on the visible sub option once the installed scope activates', () => {
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    fireEvent.keyDown(screen.getByRole('radio', { name: '全部类型' }), { key: 'ArrowRight' });
    // The page owns the scope, so the test applies the reported change itself.
    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: '全部' })).toHaveFocus();
  });

  it('activates the installed scope together with the sub option it was chosen from', () => {
    const onScopeChange = vi.fn();
    const onInstalledScopeChange = vi.fn();
    render(<DirectoryScopeFilters
      scope="all"
      onScopeChange={onScopeChange}
      installedScope="all"
      onInstalledScopeChange={onInstalledScopeChange}
    />);

    // The default sub option still activates the installed scope.
    fireEvent.click(screen.getByRole('radio', { name: '全部' }));
    expect(onScopeChange).toHaveBeenCalledWith('installed');
    expect(onInstalledScopeChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: '可更新' }));
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('reports sub scope changes without re-selecting the installed scope', () => {
    const onScopeChange = vi.fn();
    const onInstalledScopeChange = vi.fn();
    render(<DirectoryScopeFilters
      scope="installed"
      onScopeChange={onScopeChange}
      installedScope="all"
      onInstalledScopeChange={onInstalledScopeChange}
    />);

    fireEvent.click(screen.getByRole('radio', { name: '可更新' }));
    expect(onScopeChange).not.toHaveBeenCalled();
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('moves the sub scope selection with arrow keys', () => {
    const onInstalledScopeChange = vi.fn();
    render(<DirectoryScopeFilters
      scope="installed"
      onScopeChange={vi.fn()}
      installedScope="all"
      onInstalledScopeChange={onInstalledScopeChange}
    />);

    fireEvent.keyDown(screen.getByRole('radio', { name: '全部' }), { key: 'ArrowRight' });
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('keeps the accessible names of both levels in compact mode', () => {
    render(<DirectoryScopeFilters compact scope="all" onScopeChange={vi.fn()} />);

    for (const name of ['全部类型', '已安装', '已收藏']) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: '可更新' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: '已安装范围' })).toBeInTheDocument();
  });
});

describe('useDirectoryScope', () => {
  const items = [
    { packageId: 'mod:a', latestRelease: { version: '2.0.0' } },
    { packageId: 'mod:b', latestRelease: { version: '1.0.0' } },
    { packageId: 'dlc:c', latestRelease: { version: '1.0.0' } },
  ];
  const installed = new Set(['mod:a', 'mod:b']);

  it('filters by the installed baseline and offers the latest release', () => {
    const { result } = renderHook(() => useDirectoryScope(
      items,
      installed,
      vi.fn(),
      (packageId, latestAvailableVersion) => (
        latestAvailableVersion === '2.0.0' && installed.has(packageId)
      ),
    ));
    expect(result.current.visibleItems).toEqual(items);

    act(() => result.current.onScopeChange('installed'));
    expect(result.current.visibleItems.map(({ packageId }) => packageId)).toEqual(['mod:a', 'mod:b']);

    act(() => result.current.onInstalledScopeChange('updatable'));
    expect(result.current.visibleItems.map(({ packageId }) => packageId)).toEqual(['mod:a']);
  });
});
