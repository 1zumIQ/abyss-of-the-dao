/** @vitest-environment jsdom */

import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FAVORITE_PACKAGES_STORAGE_KEY, decodeStoredFavoritePackages } from '@daoyuan/registry/domain/favorite-packages';
import { registryMessages } from '@daoyuan/registry/messages';
import { PackageFavoriteButton } from './PackageFavoriteButton';
import { setFavoritePackage, useFavoritePackages } from './use-favorite-packages';

const ALPHA = 'dlc:daoyuan.alpha';
const MOD = 'mod:pub_v1_0123456789abcdef0123456789abcdef.tools';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);
const addAlpha = () => t('add_value_to_favorites', { value1: 'Alpha' });
const removeAlpha = () => t('remove_value_from_favorites', { value1: 'Alpha' });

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

  it.each([
    ['malformed', 'not json'],
    ['unversioned', `["${ALPHA}"]`],
    ['future', `{"schemaVersion":2,"data":["${ALPHA}"]}`],
    ['invalid package id', '{"schemaVersion":1,"data":["mod:x"]}'],
  ])('rejects %s bytes', (_kind, raw) => {
    expect(decodeStoredFavoritePackages(raw)).toEqual({ readable: false });
  });

  // The stored envelope is a persisted contract, so its bytes are pinned.
  it('writes the v1 envelope in favoriting order', () => {
    expect(setFavoritePackage(MOD, true)).toBe(true);
    expect(setFavoritePackage(ALPHA, true)).toBe(true);
    expect(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY))
      .toBe(`{"schemaVersion":1,"data":["${MOD}","${ALPHA}"]}`);
  });

  it('removes one package and keeps the rest', () => {
    setFavoritePackage(MOD, true);
    setFavoritePackage(ALPHA, true);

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
  async function renderReadyButton() {
    render(<PackageFavoriteButton appearance="bookmark" packageId={ALPHA} displayName="Alpha" />);
    const add = await screen.findByRole('button', { name: addAlpha() });
    await waitFor(() => expect(add).toBeEnabled());
    return add;
  }

  it('starts unpressed for a package that is not a favorite', async () => {
    const add = await renderReadyButton();

    expect(add).toHaveAttribute('aria-pressed', 'false');
  });

  it('adds the package and reports it pressed', async () => {
    fireEvent.click(await renderReadyButton());

    expect(screen.getByRole('button', { name: removeAlpha() })).toHaveAttribute('aria-pressed', 'true');
    expect(decodeStoredFavoritePackages(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY)))
      .toEqual({ readable: true, packageIds: [ALPHA] });
  });

  it('removes the package again and reports it unpressed', async () => {
    fireEvent.click(await renderReadyButton());

    fireEvent.click(screen.getByRole('button', { name: removeAlpha() }));

    expect(screen.getByRole('button', { name: addAlpha() })).toHaveAttribute('aria-pressed', 'false');
    expect(decodeStoredFavoritePackages(window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY)))
      .toEqual({ readable: true, packageIds: [] });
  });

  it('explains why favorites are unavailable when stored bytes cannot be read', async () => {
    window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, 'not json');
    render(<PackageFavoriteButton appearance="bookmark" packageId={ALPHA} displayName="Alpha" />);
    const button = screen.getByRole('button', { name: addAlpha() });

    await waitFor(() => expect(button).toHaveAccessibleDescription(t('saved_favorites_in_this_browser_could_not_be_read')));
    expect(button).toBeDisabled();
  });

  it('explains why favorites are unavailable when the browser refuses storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is disabled', 'SecurityError');
    });
    render(<PackageFavoriteButton appearance="bookmark" packageId={ALPHA} displayName="Alpha" />);
    const button = screen.getByRole('button', { name: addAlpha() });

    await waitFor(() => expect(button).toHaveAccessibleDescription(t('favorites_need_browser_storage_which_is_unavailable_here')));
    expect(button).toBeDisabled();
  });
});
