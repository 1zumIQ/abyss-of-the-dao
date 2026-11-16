/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing';

import type { IsPackageUpdatable } from '@daoyuan/registry/action-slots';

import { FAVORITE_PACKAGES_STORAGE_KEY } from '@daoyuan/registry/domain/favorite-packages';
import { setFavoritePackage } from '../favorites/use-favorite-packages';
import { DirectoryScopeFilters, directoryScopeEmptyState, useDirectoryScope } from './DirectoryScopeFilters';

describe('DirectoryScopeFilters', () => {
  it('exposes the three scopes as radios', () => {
    render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    const group = screen.getByRole('radiogroup', { name: "Directory scope" });
    expect(within(group).getByRole('radio', { name: "All works" })).toBeChecked();
    expect(within(group).getByRole('radio', { name: "Installed" })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: "Favorited" })).not.toBeChecked();

    expect(within(group).getByRole('radiogroup', { name: "Installed scope" })).toBeInTheDocument();
  });

  it('reports the selected scope and marks it checked', () => {
    const onScopeChange = vi.fn();
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.click(screen.getByRole('radio', { name: "Installed" }));
    expect(onScopeChange).toHaveBeenCalledWith('installed');

    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={onScopeChange} />);
    expect(screen.getByRole('radio', { name: "Installed" })).toBeChecked();
    expect(screen.getByRole('radio', { name: "All works" })).not.toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: "Favorited" }));
    expect(onScopeChange).toHaveBeenLastCalledWith('favorited');
    rerender(<DirectoryScopeFilters scope="favorited" onScopeChange={onScopeChange} />);
    expect(screen.getByRole('radio', { name: "Favorited" })).toBeChecked();
  });

  it('moves the scope selection with arrow keys', () => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.keyDown(screen.getByRole('radio', { name: "All works" }), { key: 'ArrowRight' });
    expect(onScopeChange).toHaveBeenCalledWith('installed');

    fireEvent.keyDown(screen.getByRole('radio', { name: "All works" }), { key: 'ArrowLeft' });
    expect(onScopeChange).toHaveBeenLastCalledWith('favorited');
  });

  it('parks the caret on the visible sub option once the installed scope activates', () => {
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    fireEvent.keyDown(screen.getByRole('radio', { name: "All works" }), { key: 'ArrowRight' });
    // The page owns the scope, so the test applies the reported change itself.
    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: "All" })).toHaveFocus();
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
    fireEvent.click(screen.getByRole('radio', { name: "All" }));
    expect(onScopeChange).toHaveBeenCalledWith('installed');
    expect(onInstalledScopeChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: "Update available" }));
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

    fireEvent.click(screen.getByRole('radio', { name: "Update available" }));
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

    fireEvent.keyDown(screen.getByRole('radio', { name: "All" }), { key: 'ArrowRight' });
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('leaves the sub options for the neighboring scopes at either end', () => {
    const onScopeChange = vi.fn();
    const onInstalledScopeChange = vi.fn();
    render(<DirectoryScopeFilters
      scope="installed"
      onScopeChange={onScopeChange}
      installedScope="updatable"
      onInstalledScopeChange={onInstalledScopeChange}
    />);

    fireEvent.keyDown(screen.getByRole('radio', { name: "Update available" }), { key: 'ArrowRight' });
    expect(onScopeChange).toHaveBeenLastCalledWith('favorited');
    expect(screen.getByRole('radio', { name: "Favorited" })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('radio', { name: "All" }), { key: 'ArrowLeft' });
    expect(onScopeChange).toHaveBeenLastCalledWith('all');
    expect(screen.getByRole('radio', { name: "All works" })).toHaveFocus();
    expect(onInstalledScopeChange).not.toHaveBeenCalled();
  });

  it('gives the checked favorited scope the group\'s tab stop', () => {
    render(<DirectoryScopeFilters scope="favorited" onScopeChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: "Favorited" })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: "All works" })).toHaveAttribute('tabindex', '-1');
  });

  it('keeps the accessible names of both levels in compact mode', () => {
    render(<DirectoryScopeFilters compact scope="all" onScopeChange={vi.fn()} />);

    for (const name of ["All works", "Installed", "Favorited"]) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: "Update available" })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: "Installed scope" })).toBeInTheDocument();
  });
});

describe('useDirectoryScope', () => {
  const items = [
    { packageId: 'mod:a', latestRelease: { version: '2.0.0' } },
    { packageId: 'mod:b', latestRelease: { version: '1.0.0' } },
    { packageId: 'dlc:c', latestRelease: { version: '1.0.0' } },
  ];
  const installed = new Set(['mod:a', 'mod:b']);

  const isUpdatable: IsPackageUpdatable = (packageId, latestAvailableVersion) => (
    latestAvailableVersion === '2.0.0' && installed.has(packageId)
  );

  it('filters by the installed baseline and offers the latest release', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { result } = renderHook(() => useDirectoryScope(items, installed, isUpdatable), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter hasMemory onUrlUpdate={onUrlUpdate}>{children}</NuqsTestingAdapter>
      ),
    });
    expect(result.current.visibleItems).toEqual(items);

    act(() => result.current.onScopeChange('installed'));
    expect(result.current.visibleItems.map(({ packageId }) => packageId)).toEqual(['mod:a', 'mod:b']);

    act(() => result.current.onInstalledScopeChange('updatable'));
    expect(result.current.visibleItems.map(({ packageId }) => packageId)).toEqual(['mod:a']);
    // Scope changes rewrite the current entry instead of adding Back history.
    await waitFor(() => expect(onUrlUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      queryString: '?scope=installed&installed=updatable',
      options: expect.objectContaining({ history: 'replace' }),
    })));
  });

  it('restores the scope from the URL when the directory is revisited', () => {
    const { result } = renderHook(() => useDirectoryScope(items, installed, isUpdatable), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams="?scope=installed&installed=updatable">{children}</NuqsTestingAdapter>
      ),
    });

    expect(result.current.scope).toBe('installed');
    expect(result.current.installedScope).toBe('updatable');
    expect(result.current.visibleItems.map(({ packageId }) => packageId)).toEqual(['mod:a']);
  });

  describe('favorited scope', () => {
    afterEach(() => window.localStorage.clear());

    it('shows only this browser\'s favorites and follows changes to them', async () => {
      const alpha = 'dlc:daoyuan.alpha';
      const beta = 'dlc:daoyuan.beta';
      const packages = [alpha, beta, 'dlc:daoyuan.gamma']
        .map((packageId) => ({ packageId, latestRelease: { version: '1.0.0' } }));
      window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, `{"schemaVersion":1,"data":["${beta}"]}`);
      const { result } = renderHook(() => useDirectoryScope(packages, new Set(), () => false), {
        wrapper: ({ children }) => (
          <NuqsTestingAdapter searchParams="?scope=favorited">{children}</NuqsTestingAdapter>
        ),
      });
      const visible = () => result.current.visibleItems.map(({ packageId }) => packageId);

      await waitFor(() => expect(visible()).toEqual([beta]));
      act(() => { setFavoritePackage(alpha, true); });
      expect(visible()).toEqual([alpha, beta]);
      act(() => { setFavoritePackage(beta, false); });
      expect(visible()).toEqual([alpha]);
    });

    it('describes an empty favorited scope', () => {
      expect(directoryScopeEmptyState('favorited', 'all')).toEqual({
        title: "No favorites yet",
        description: expect.stringContaining("Favorites are saved in this browser"),
      });
      expect(directoryScopeEmptyState('favorited', 'all', undefined, true)?.title).toBe("No favorites under these filters");
    });
  });
});
