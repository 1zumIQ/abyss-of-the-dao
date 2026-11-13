/** @vitest-environment jsdom */

import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FAVORITE_PACKAGES_STORAGE_KEY, decodeStoredFavoritePackages } from '@daoyuan/registry/domain/favorite-packages';
import { PackageFavoriteButton } from './PackageFavoriteButton';
import { setFavoritePackage, useFavoritePackages } from './use-favorite-packages';

const ALPHA = 'dlc:daoyuan.alpha';
const MOD = 'mod:pub_v1_0123456789abcdef0123456789abcdef.tools';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('favorite package storage', () => {
  it('reads v1 bytes and treats absent bytes as no favorites', () => {
    expect(decodeStoredFavoritePackages(`{"schemaVersion":1,"data":["${ALPHA}","${MOD}","${ALPHA}"]}`))
      .toEqual({ readable: true, packageIds: [ALPHA, MOD] });
    expect(decodeStoredFavoritePackages(null)).toEqual({ readable: true, packageIds: [] });
  });

  it('rejects malformed, unversioned, and future bytes', () => {
    for (const raw of ['not json', `["${ALPHA}"]`, `{"schemaVersion":2,"data":["${ALPHA}"]}`, '{"schemaVersion":1,"data":["mod:x"]}']) {
      expect(decodeStoredFavoritePackages(raw)).toEqual({ readable: false });
    }
  });

  it('writes the v1 envelope in favoriting order', () => {
    expect(setFavoritePackage(MOD, true)).toBe(true);
    expect(setFavoritePackage(ALPHA, true)).toBe(true);
    expect(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY))
      .toBe(`{"schemaVersion":1,"data":["${MOD}","${ALPHA}"]}`);
    expect(setFavoritePackage(MOD, false)).toBe(true);
    expect(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY))
      .toBe(`{"schemaVersion":1,"data":["${ALPHA}"]}`);
  });

  it('keeps unreadable bytes instead of overwriting them', () => {
    const future = `{"schemaVersion":2,"data":{"ids":["${ALPHA}"]}}`;
    window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, future);
    expect(setFavoritePackage(MOD, true)).toBe(false);
    expect(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY)).toBe(future);
  });
});

describe('useFavoritePackages', () => {
  it('follows writes from another tab', async () => {
    const { result } = renderHook(() => useFavoritePackages());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.packageIds.size).toBe(0);

    act(() => {
      window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, `{"schemaVersion":1,"data":["${ALPHA}"]}`);
      window.dispatchEvent(new StorageEvent('storage', { key: FAVORITE_PACKAGES_STORAGE_KEY }));
    });
    expect([...result.current.packageIds]).toEqual([ALPHA]);
  });

  it('adds to favorites another tab saved after this one last read them', async () => {
    const { result } = renderHook(() => useFavoritePackages());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    // Another tab writes without this tab seeing a storage event yet.
    window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, `{"schemaVersion":1,"data":["${MOD}"]}`);

    act(() => { setFavoritePackage(ALPHA, true); });
    expect([...result.current.packageIds]).toEqual([MOD, ALPHA]);
  });
});

describe('PackageFavoriteButton', () => {
  it('toggles the package and reports its state', async () => {
    render(<PackageFavoriteButton packageId={ALPHA} displayName="Alpha" />);
    const add = await screen.findByRole('button', { name: "Add Alpha to favorites" });
    await waitFor(() => expect(add).toBeEnabled());
    expect(add).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(add);
    const remove = screen.getByRole('button', { name: "Remove Alpha from favorites" });
    expect(remove).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY)).toContain(ALPHA);

    fireEvent.click(remove);
    expect(screen.getByRole('button', { name: "Add Alpha to favorites" })).toHaveAttribute('aria-pressed', 'false');
  });

  it('explains why favorites are unavailable when stored bytes cannot be read', async () => {
    window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, 'not json');
    render(<PackageFavoriteButton packageId={ALPHA} displayName="Alpha" />);
    const button = screen.getByRole('button', { name: "Add Alpha to favorites" });
    await waitFor(() => expect(button).toHaveAttribute('title', "Saved favorites in this browser could not be read"));
    expect(button).toBeDisabled();
  });
});
