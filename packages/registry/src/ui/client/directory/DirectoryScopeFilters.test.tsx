/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import type { IsPackageUpdatable } from '@daoyuan/registry/action-slots';

import { FAVORITE_PACKAGES_STORAGE_KEY } from '@daoyuan/registry/domain/favorite-packages';
import { registryMessages } from '@daoyuan/registry/messages';
import { setFavoritePackage } from '../favorites/use-favorite-packages';
import { DirectoryScopeFilters, directoryScopeEmptyState, useDirectoryScope } from './DirectoryScopeFilters';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);
const radio = (key: keyof typeof registryMessages.en) => screen.getByRole('radio', { name: t(key) });

describe('DirectoryScopeFilters', () => {
  it('exposes the three scopes as radios with the installed sub scope inside', () => {
    render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    const group = screen.getByRole('radiogroup', { name: t('directory_scope') });
    expect(within(group).getByRole('radio', { name: t('all_works') })).toBeChecked();
    expect(within(group).getByRole('radio', { name: t('installed') })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: t('favorited') })).not.toBeChecked();
    expect(within(group).getByRole('radiogroup', { name: t('installed_scope') })).toBeInTheDocument();
  });

  it.each([
    ['installed', 'installed'],
    ['favorited', 'favorited'],
  ] as const)('reports a click on the %s scope', (key, scope) => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.click(radio(key));

    expect(onScopeChange).toHaveBeenCalledWith(scope);
  });

  it.each([
    ['installed', 'installed'],
    ['favorited', 'favorited'],
  ] as const)('marks the controlled %s scope checked', (scope, key) => {
    render(<DirectoryScopeFilters scope={scope} onScopeChange={vi.fn()} />);

    expect(radio(key)).toBeChecked();
    expect(radio('all_works')).not.toBeChecked();
  });

  it.each([
    ['ArrowRight', 'installed'],
    ['ArrowLeft', 'favorited'],
  ] as const)('moves the scope selection with %s', (key, scope) => {
    const onScopeChange = vi.fn();
    render(<DirectoryScopeFilters scope="all" onScopeChange={onScopeChange} />);

    fireEvent.keyDown(radio('all_works'), { key });

    expect(onScopeChange).toHaveBeenCalledWith(scope);
  });

  it('parks the caret on the visible sub option once the installed scope activates', () => {
    const { rerender } = render(<DirectoryScopeFilters scope="all" onScopeChange={vi.fn()} />);

    fireEvent.keyDown(radio('all_works'), { key: 'ArrowRight' });
    // The page owns the scope, so the test applies the reported change itself.
    rerender(<DirectoryScopeFilters scope="installed" onScopeChange={vi.fn()} />);

    expect(radio('all')).toHaveFocus();
  });

  function renderInstalledControls(scope: 'all' | 'installed', installedScope: 'all' | 'updatable' = 'all') {
    const onScopeChange = vi.fn();
    const onInstalledScopeChange = vi.fn();
    render(<DirectoryScopeFilters
      scope={scope}
      onScopeChange={onScopeChange}
      installedScope={installedScope}
      onInstalledScopeChange={onInstalledScopeChange}
    />);
    return { onScopeChange, onInstalledScopeChange };
  }

  it('activates the installed scope from its default sub option', () => {
    const { onScopeChange, onInstalledScopeChange } = renderInstalledControls('all');

    fireEvent.click(radio('all'));

    expect(onScopeChange).toHaveBeenCalledWith('installed');
    expect(onInstalledScopeChange).not.toHaveBeenCalled();
  });

  it('activates the installed scope together with the updatable sub option', () => {
    const { onScopeChange, onInstalledScopeChange } = renderInstalledControls('all');

    fireEvent.click(radio('update_available'));

    expect(onScopeChange).toHaveBeenCalledWith('installed');
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('reports sub scope changes without re-selecting the installed scope', () => {
    const { onScopeChange, onInstalledScopeChange } = renderInstalledControls('installed');

    fireEvent.click(radio('update_available'));

    expect(onScopeChange).not.toHaveBeenCalled();
    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it('moves the sub scope selection with arrow keys', () => {
    const { onInstalledScopeChange } = renderInstalledControls('installed');

    fireEvent.keyDown(radio('all'), { key: 'ArrowRight' });

    expect(onInstalledScopeChange).toHaveBeenCalledWith('updatable');
  });

  it.each([
    ['the last sub option to the next scope', 'update_available', 'ArrowRight', 'favorited', 'favorited'],
    ['the first sub option to the previous scope', 'all', 'ArrowLeft', 'all', 'all_works'],
  ] as const)('leaves %s', (_, from, key, scope, focused) => {
    const { onScopeChange, onInstalledScopeChange } = renderInstalledControls('installed', 'updatable');

    fireEvent.keyDown(radio(from), { key });

    expect(onScopeChange).toHaveBeenLastCalledWith(scope);
    expect(radio(focused)).toHaveFocus();
    expect(onInstalledScopeChange).not.toHaveBeenCalled();
  });

  it('gives the checked favorited scope the group\'s tab stop', () => {
    render(<DirectoryScopeFilters scope="favorited" onScopeChange={vi.fn()} />);

    expect(radio('favorited')).toHaveAttribute('tabindex', '0');
    expect(radio('all_works')).toHaveAttribute('tabindex', '-1');
  });

  it('keeps the accessible names of both levels in compact mode', () => {
    render(<DirectoryScopeFilters compact scope="all" onScopeChange={vi.fn()} />);

    for (const key of ['all_works', 'installed', 'favorited', 'update_available'] as const) {
      expect(radio(key)).toBeInTheDocument();
    }
    expect(screen.getByRole('radiogroup', { name: t('installed_scope') })).toBeInTheDocument();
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

  function renderScope(adapter: Readonly<{ searchParams?: string; onUrlUpdate?: OnUrlUpdateFunction }> = {}) {
    return renderHook(() => useDirectoryScope(items, installed, isUpdatable), {
      wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
        <NuqsTestingAdapter hasMemory {...adapter}>{children}</NuqsTestingAdapter>
      ),
    });
  }
  const visibleIds = (view: ReturnType<typeof renderScope>) => view.result.current.visibleItems.map(({ packageId }) => packageId);

  it('shows every loaded item in the all scope', () => {
    const view = renderScope();

    expect(view.result.current.visibleItems).toEqual(items);
  });

  it('narrows the installed scope to the installed baseline', () => {
    const view = renderScope();

    act(() => view.result.current.onScopeChange('installed'));

    expect(visibleIds(view)).toEqual(['mod:a', 'mod:b']);
  });

  it('narrows the updatable sub scope to installed items with a newer latest release', () => {
    const view = renderScope();
    act(() => view.result.current.onScopeChange('installed'));

    act(() => view.result.current.onInstalledScopeChange('updatable'));

    expect(visibleIds(view)).toEqual(['mod:a']);
  });

  it('writes scope changes to the URL by replacing the current entry instead of adding Back history', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const view = renderScope({ onUrlUpdate });

    act(() => view.result.current.onScopeChange('installed'));
    act(() => view.result.current.onInstalledScopeChange('updatable'));

    await waitFor(() => expect(onUrlUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      queryString: '?scope=installed&installed=updatable',
      options: expect.objectContaining({ history: 'replace' }),
    })));
  });

  it('restores the scope from the URL when the directory is revisited', () => {
    const view = renderScope({ searchParams: '?scope=installed&installed=updatable' });

    expect(view.result.current.scope).toBe('installed');
    expect(view.result.current.installedScope).toBe('updatable');
    expect(visibleIds(view)).toEqual(['mod:a']);
  });

  describe('favorited scope', () => {
    afterEach(() => window.localStorage.clear());

    const alpha = 'dlc:daoyuan.alpha';
    const beta = 'dlc:daoyuan.beta';
    const packages = [alpha, beta, 'dlc:daoyuan.gamma']
      .map((packageId) => ({ packageId, latestRelease: { version: '1.0.0' } }));

    /** Seeds this browser's stored favorites (the persisted v1 envelope) and opens the favorited scope. */
    function renderFavorites(stored: readonly string[]) {
      window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, data: stored }));
      const { result } = renderHook(() => useDirectoryScope(packages, new Set(), () => false), {
        wrapper: ({ children }) => (
          <NuqsTestingAdapter searchParams="?scope=favorited">{children}</NuqsTestingAdapter>
        ),
      });
      return () => result.current.visibleItems.map(({ packageId }) => packageId);
    }

    it('shows only this browser\'s stored favorites', async () => {
      const visible = renderFavorites([beta]);

      await waitFor(() => expect(visible()).toEqual([beta]));
    });

    it('follows favorites added and removed while it is shown', async () => {
      const visible = renderFavorites([beta]);
      await waitFor(() => expect(visible()).toEqual([beta]));

      act(() => { setFavoritePackage(alpha, true); });
      expect(visible()).toEqual([alpha, beta]);
      act(() => { setFavoritePackage(beta, false); });

      expect(visible()).toEqual([alpha]);
    });

    it.each([
      [false, 'no_favorited_content_yet'],
      [true, 'no_favorited_content_under_the_current_filters'],
    ] as const)('describes an empty favorited scope (filters active: %s)', (filtersActive, title) => {
      expect(directoryScopeEmptyState('favorited', 'all', t, filtersActive, 'ready')).toEqual({
        title: t(title),
        description: t('select_the_star_on_a_work_to_keep_it_here'),
      });
    });

    it.each([
      ['unavailable', 'favorites_need_browser_storage_which_is_unavailable_here'],
      ['unreadable', 'saved_favorites_in_this_browser_could_not_be_read'],
    ] as const)('says that favorites are %s instead of empty', (status, title) => {
      expect(directoryScopeEmptyState('favorited', 'all', t, false, status)?.title).toBe(t(title));
    });
  });
});
