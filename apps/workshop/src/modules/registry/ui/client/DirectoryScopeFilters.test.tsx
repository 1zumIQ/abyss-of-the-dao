/** @vitest-environment jsdom */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { DirectoryScopeFilters } from './DirectoryScopeFilters';

describe('DirectoryScopeFilters', () => {
  it('renders segment control with default full labels and accessible roles', () => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    const group = screen.getByRole('group', { name: '目录范围' });
    expect(group).toHaveClass('c-directory-scope');
    expect(group).toHaveClass('c-directory-scope--desktop');
    expect(group.style.getPropertyValue('--scope-control-index')).toBe('0');
    expect(group.style.getPropertyValue('--scope-control-count')).toBe('3');

    const allRadio = within(group).getByRole('radio', { name: '全部类型' });
    expect(allRadio).toHaveAttribute('aria-checked', 'true');
    expect(allRadio).toHaveTextContent('全部类型');

    const installedRadio = within(group).getByRole('radio', { name: '已安装' });
    expect(installedRadio).toHaveAttribute('aria-checked', 'false');
    expect(installedRadio).toHaveTextContent('已安装');

    const favoritesRadio = within(group).getByRole('radio', { name: '已收藏' });
    expect(favoritesRadio).toBeDisabled();
    expect(favoritesRadio).toHaveAttribute('title', '收藏功能暂未开放');
  });

  it('updates CSS variable index and triggers onScopeChange when selecting installed', () => {
    const onScopeChange = vi.fn();
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    const group = screen.getByRole('group', { name: '目录范围' });
    fireEvent.click(within(group).getByRole('radio', { name: '已安装' }));
    expect(onScopeChange).toHaveBeenCalledWith('installed');

    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={onScopeChange} />);
    expect(group.style.getPropertyValue('--scope-control-index')).toBe('1');
    expect(within(group).getByRole('radio', { name: '已安装' })).toHaveAttribute('aria-checked', 'true');
  });

  it('renders compact labels when compact={true}', () => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters compact scope="all" onScopeChange={onScopeChange} />);

    const group = screen.getByRole('group', { name: '目录范围' });
    expect(group).toHaveClass('c-directory-scope--compact');

    const allRadio = within(group).getByRole('radio', { name: '全部类型' });
    expect(allRadio).toHaveTextContent('全部');

    const installedRadio = within(group).getByRole('radio', { name: '已安装' });
    expect(installedRadio).toHaveTextContent('安装');

    const favoritesRadio = within(group).getByRole('radio', { name: '已收藏' });
    expect(favoritesRadio).toHaveTextContent('收藏');
  });
});
