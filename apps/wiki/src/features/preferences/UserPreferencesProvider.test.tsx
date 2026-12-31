import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import {
  UserPreferencesProvider,
  useUserPreferences,
} from "./UserPreferencesProvider";
import { IMAGE_PREFERENCES_STORAGE_KEY, PORTRAIT_STORAGE_KEY, FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import { encodeFavoriteListPreference, encodeVersionPreference } from '@/features/preferences/preference-storage-codecs';

function Probe() {
  const {
    favoriteIds,
    favoriteList,
    defaultVersion,
    portraitPreferences,
    imagePreferences,
    isFavoriteListHydrated,
    toggleFavorite,
    setDefaultVersion,
    setPortraitPreference,
    setImagePreference,
  } = useUserPreferences();
  const activePortraitPreferences = [
    portraitPreferences.female ? 'female' : '',
    portraitPreferences.special ? 'special' : '',
  ].filter(Boolean).join('+') || 'male';
  return (
    <div>
      <p data-testid="favorites">{[...favoriteIds].join(',')}</p>
      <p data-testid="favorite-list">{favoriteList.join(',')}</p>
      <p data-testid="version">{defaultVersion}</p>
      <p data-testid="portrait">{activePortraitPreferences}</p>
      <p data-testid="image-nai">{String(imagePreferences.nai)}</p>
      <p data-testid="image-real">{String(imagePreferences.real)}</p>
      <p data-testid="favorites-hydrated">{String(isFavoriteListHydrated)}</p>
      <button type="button" onClick={() => toggleFavorite('wiki:2')}>toggle favorite</button>
      <button type="button" onClick={() => setDefaultVersion('v49')}>set version</button>
      <button type="button" onClick={() => setPortraitPreference('female', true)}>enable female</button>
      <button type="button" onClick={() => setPortraitPreference('special', true)}>enable special</button>
      <button type="button" onClick={() => setPortraitPreference('female', false)}>disable female</button>
      <button type="button" onClick={() => setImagePreference('nai', true)}>enable nai</button>
      <button type="button" onClick={() => setImagePreference('real', true)}>enable real</button>
    </div>
  );
}

function ImportProbe() {
  const { favoriteList, defaultVersion, isFavoriteListHydrated, isVersionHydrated, mergeImportedPreferences } = useUserPreferences();
  const [result, setResult] = useState('');

  return (
    <div>
      <p data-testid="favorite-list">{favoriteList.join(',')}</p>
      <p data-testid="version">{defaultVersion}</p>
      <p data-testid="hydrated">{String(isFavoriteListHydrated && isVersionHydrated)}</p>
      <p data-testid="import-result">{result}</p>
      <button
        type="button"
        onClick={() => {
          const nextResult = mergeImportedPreferences({
            favorites: ['wiki:139', 'wiki:2'],
            defaultVersion: 'v52',
          });
          setResult(nextResult.ok ? 'ok' : nextResult.code);
        }}
      >
        import preferences
      </button>
    </div>
  );
}

/** What a browser does in this tab when another tab stores a value. */
function storeFromAnotherTab(key: string, newValue: string | null) {
  const oldValue = window.localStorage.getItem(key);
  if (newValue === null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: window.localStorage }));
}

describe('UserPreferencesProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hydrates favorites and version from localStorage and writes updates back', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['林若悠', 1, '乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v50'));
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('favorites')).toHaveTextContent('wiki:2,wiki:251'));
    expect(screen.getByTestId('favorite-list')).toHaveTextContent('wiki:2,wiki:251');
    expect(screen.getByTestId('version')).toHaveTextContent('v50');
    expect(screen.getByTestId('portrait')).toHaveTextContent('female');
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 3,
        data: { female: true, special: false },
      });
    });

    await user.click(screen.getByRole('button', { name: 'toggle favorite' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 2,
        data: ['wiki:251'],
      });
    });

    await user.click(screen.getByRole('button', { name: 'set version' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(VERSION_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 1,
        data: 'v49',
      });
    });

    await user.click(screen.getByRole('button', { name: 'enable special' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 3,
        data: { female: true, special: true },
      });
    });
  });

  it('repairs corrupt favorites storage after hydration', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['林若悠', 1, null, '乔梦玉']));

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('favorite-list')).toHaveTextContent('wiki:2,wiki:251'));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 2,
        data: ['wiki:2', 'wiki:251'],
      });
    });
  });

  it('rewrites a stored v1 name list as permanent character IDs after hydration', async () => {
    // Frozen v1 bytes; `云无羁` is not a registry name, so it is dropped.
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, '{"schemaVersion":1,"data":["林若悠","云无羁","乔梦玉","林若悠"]}');

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY))
        .toBe('{"schemaVersion":2,"data":["wiki:2","wiki:251"]}');
    });
    expect(screen.getByTestId('favorite-list')).toHaveTextContent('wiki:2,wiki:251');
  });

  it('normalizes corrupt version storage to the initial concrete version', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('latest'));

    render(
      <UserPreferencesProvider initialVersion="v50">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('version')).toHaveTextContent('v50'));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(VERSION_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 1,
        data: 'v50',
      });
    });
  });

  it('normalizes corrupt portrait storage to disabled preferences', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('unknown'));

    render(
      <UserPreferencesProvider initialVersion="v50">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('portrait')).toHaveTextContent('male'));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 3,
        data: { female: false, special: false },
      });
    });
  });

  it('updates portrait preferences independently and stores them together', async () => {
    const user = userEvent.setup();
    const stored = () => JSON.parse(window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? 'null');

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'enable female' }));
    await waitFor(() => expect(stored()).toEqual({ schemaVersion: 3, data: { female: true, special: false } }));

    await user.click(screen.getByRole('button', { name: 'enable special' }));
    await waitFor(() => expect(screen.getByTestId('portrait')).toHaveTextContent('female+special'));

    await user.click(screen.getByRole('button', { name: 'disable female' }));
    await waitFor(() => expect(stored()).toEqual({ schemaVersion: 3, data: { female: false, special: true } }));
    expect(screen.getByTestId('portrait')).toHaveTextContent('special');
  });

  it('defaults image preferences off and persists independent toggles as a v1 envelope', async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    expect(screen.getByTestId('image-nai')).toHaveTextContent('false');
    expect(screen.getByTestId('image-real')).toHaveTextContent('false');
    await user.click(screen.getByRole('button', { name: 'enable nai' }));
    await waitFor(() => expect(screen.getByTestId('image-nai')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'enable real' }));
    await waitFor(() => expect(screen.getByTestId('image-real')).toHaveTextContent('true'));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(IMAGE_PREFERENCES_STORAGE_KEY) ?? 'null')).toEqual({
        schemaVersion: 1,
        data: { nai: true, real: true },
      });
    });
  });

  it('fails closed on the discarded pre-release image preference shape', async () => {
    window.localStorage.setItem(IMAGE_PREFERENCES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      data: { nai: true },
    }));

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('image-nai')).toHaveTextContent('false'));
    expect(screen.getByTestId('image-real')).toHaveTextContent('false');
  });

  it('fails closed to disabled image preferences on unrecognized stored values', async () => {
    window.localStorage.setItem(IMAGE_PREFERENCES_STORAGE_KEY, JSON.stringify('nai'));

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('image-nai')).toHaveTextContent('false'));
  });

  it('synchronizes version preference to cookies', async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => {
      expect(document.cookie).toContain('default-version=v51');
    });

    await user.click(screen.getByRole('button', { name: 'set version' }));
    await waitFor(() => {
      expect(document.cookie).toContain('default-version=v49');
    });
  });

  it('merges imported preferences through provider state and persistent storage', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['林若悠', '乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <ImportProbe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('hydrated')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'import preferences' }));

    expect(screen.getByTestId('import-result')).toHaveTextContent('ok');
    await waitFor(() => expect(screen.getByTestId('favorite-list')).toHaveTextContent('wiki:139,wiki:2,wiki:251'));
    expect(screen.getByTestId('version')).toHaveTextContent('v52');
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 2,
      data: ['wiki:139', 'wiki:2', 'wiki:251'],
    });
    expect(JSON.parse(window.localStorage.getItem(VERSION_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: 'v52',
    });
    expect(document.cookie).toContain('default-version=v52');
  });

  it('does not update provider state when import persistence fails', async () => {
    const previousFavoriteListRaw = encodeFavoriteListPreference(['wiki:251']);
    const previousVersionRaw = encodeVersionPreference('v49');
    const importedVersionRaw = encodeVersionPreference('v52');
    const nativeSetItem = Storage.prototype.setItem;

    window.localStorage.setItem(FAVORITES_STORAGE_KEY, previousFavoriteListRaw);
    window.localStorage.setItem(VERSION_STORAGE_KEY, previousVersionRaw);
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <ImportProbe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('hydrated')).toHaveTextContent('true'));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === VERSION_STORAGE_KEY && value === importedVersionRaw) {
        throw new Error('quota');
      }

      nativeSetItem.call(this, key, value);
    });

    await user.click(screen.getByRole('button', { name: 'import preferences' }));

    expect(screen.getByTestId('import-result')).toHaveTextContent('migration_storage_not_saved');
    expect(screen.getByTestId('favorite-list')).toHaveTextContent('wiki:251');
    expect(screen.getByTestId('version')).toHaveTextContent('v49');
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(previousFavoriteListRaw);
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(previousVersionRaw);
  });

  it('reports unavailable storage without changing preferences when import snapshots cannot be read', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:251']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, encodeVersionPreference('v49'));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.isFavoriteListHydrated && result.current.isVersionHydrated).toBe(true));
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });

    const imported = result.current.mergeImportedPreferences({ favorites: ['wiki:139'], defaultVersion: 'v52' });

    expect(imported).toMatchObject({ ok: false, code: 'migration_storage_unavailable' });
    expect(result.current.favoriteList).toEqual(['wiki:251']);
    expect(result.current.defaultVersion).toBe('v49');
  });

  it('keeps a favorites list from a newer version instead of writing over it', async () => {
    const newerRaw = JSON.stringify({ schemaVersion: 3, data: { ids: ['wiki:2'] } });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, newerRaw);
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });

    await waitFor(() => expect(result.current.isFavoriteListHydrated).toBe(true));
    expect(result.current.favoriteStorage.issue).toEqual({
      kind: 'unreadable',
      reason: 'future-version',
      schemaVersion: 3,
      byteLength: new TextEncoder().encode(newerRaw).byteLength,
    });
    act(() => result.current.toggleFavorite('wiki:139'));

    expect(result.current.favoriteList).toEqual(['wiki:139']);
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(newerRaw);
  });

  it('replaces an unreadable favorites list only when asked', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, '{"schemaVersion":1,');
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });

    await waitFor(() => expect(result.current.favoriteStorage.issue).toMatchObject({
      kind: 'unreadable',
      reason: 'malformed-json',
      schemaVersion: null,
    }));
    act(() => result.current.toggleFavorite('wiki:139'));
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe('{"schemaVersion":1,');

    act(() => result.current.favoriteStorage.replaceStored());

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference(['wiki:139']));
    });
    expect(result.current.favoriteStorage.issue).toBeNull();
  });

  it('refuses to merge imported favorites into a list it could not read', async () => {
    const invalidRaw = JSON.stringify({ schemaVersion: 1, data: ['林若悠', 7] });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, invalidRaw);
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteStorage.issue).toMatchObject({ reason: 'invalid' }));

    const imported = result.current.mergeImportedPreferences({ favorites: ['wiki:139'], defaultVersion: 'v52' });

    expect(imported).toMatchObject({ ok: false, code: 'migration_favorites_unreadable' });
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(invalidRaw);
  });

  it('keeps favorites a newer tab wrote after this tab hydrated', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));
    const newerRaw = JSON.stringify({ schemaVersion: 3, data: { ids: ['wiki:2', 'wiki:139'] } });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, newerRaw);

    act(() => result.current.toggleFavorite('wiki:251'));

    await waitFor(() => expect(result.current.favoriteStorage.issue).toMatchObject({
      kind: 'unreadable',
      reason: 'future-version',
      schemaVersion: 3,
    }));
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(newerRaw);
    act(() => result.current.toggleFavorite('wiki:139'));
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(newerRaw);

    // Only an explicit replacement writes over the bytes this build cannot read.
    act(() => result.current.favoriteStorage.replaceStored());
    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY))
        .toBe(encodeFavoriteListPreference(['wiki:2', 'wiki:251', 'wiki:139']));
    });
    expect(result.current.favoriteStorage.issue).toBeNull();
  });

  it('keeps a favorite another tab added when this tab changes its own', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));

    act(() => storeFromAnotherTab(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2', 'wiki:139'])));
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2', 'wiki:139']));
    act(() => result.current.toggleFavorite('wiki:251'));

    await waitFor(() => expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY))
      .toBe(encodeFavoriteListPreference(['wiki:2', 'wiki:139', 'wiki:251'])));
  });

  it('adopts the latest favorites without echoing an older storage event', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));
    expect(write).not.toHaveBeenCalledWith(FAVORITES_STORAGE_KEY, expect.anything());

    const older = encodeFavoriteListPreference(['wiki:2', 'wiki:139']);
    const latest = encodeFavoriteListPreference(['wiki:2', 'wiki:139', 'wiki:251']);
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, latest);
    write.mockClear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: FAVORITES_STORAGE_KEY, newValue: older, storageArea: window.localStorage,
      }));
    });

    expect(result.current.favoriteList).toEqual(['wiki:2', 'wiki:139', 'wiki:251']);
    expect(write).not.toHaveBeenCalledWith(FAVORITES_STORAGE_KEY, expect.anything());
  });

  it('reports favorites a newer tab stores while this tab is open', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));
    const newerRaw = JSON.stringify({ schemaVersion: 3, data: { ids: ['wiki:2', 'wiki:139'] } });

    act(() => storeFromAnotherTab(FAVORITES_STORAGE_KEY, newerRaw));

    await waitFor(() => expect(result.current.favoriteStorage.issue).toMatchObject({
      kind: 'unreadable',
      reason: 'future-version',
      schemaVersion: 3,
    }));
    act(() => result.current.toggleFavorite('wiki:251'));
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(newerRaw);
  });

  it('merges an import into favorites another tab stored', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));
    // Another tab's write this tab has not heard of yet.
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2', 'wiki:139']));

    let imported: ReturnType<typeof result.current.mergeImportedPreferences> | undefined;
    await act(async () => {
      imported = result.current.mergeImportedPreferences({ favorites: ['wiki:251'] });
    });

    expect(imported).toMatchObject({ ok: true, value: { favoriteCount: 1 } });
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY))
      .toBe(encodeFavoriteListPreference(['wiki:251', 'wiki:2', 'wiki:139']));
  });

  it('refuses an import over favorites a newer tab wrote after hydration', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.favoriteList).toEqual(['wiki:2']));
    const newerRaw = JSON.stringify({ schemaVersion: 3, data: { ids: ['wiki:139'] } });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, newerRaw);

    const imported = result.current.mergeImportedPreferences({ favorites: ['wiki:251'] });

    expect(imported).toMatchObject({ ok: false, code: 'migration_favorites_unreadable' });
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(newerRaw);
  });

  it('reports a favorite change the browser did not save', async () => {
    const { result } = renderHook(useUserPreferences, {
      wrapper: ({ children }) => (
        <UserPreferencesProvider initialVersion="v51">{children}</UserPreferencesProvider>
      ),
    });
    await waitFor(() => expect(result.current.isFavoriteListHydrated).toBe(true));
    const nativeSetItem = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function failFavorites(
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === FAVORITES_STORAGE_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      nativeSetItem.call(this, key, value);
    });

    act(() => result.current.toggleFavorite('wiki:139'));

    await waitFor(() => expect(result.current.favoriteStorage.issue).toEqual({ kind: 'unavailable', operation: 'write' }));
    expect(result.current.favoriteList).toEqual(['wiki:139']);

    setItem.mockRestore();
    act(() => result.current.toggleFavorite('wiki:2'));
    await waitFor(() => expect(result.current.favoriteStorage.issue).toBeNull());
  });

  it('keeps the favorite toggle identity stable across a favorite change', async () => {
    const user = userEvent.setup();
    const identities: ((id: string) => void)[] = [];

    function IdentityProbe() {
      const { favoriteIds, toggleFavorite } = useUserPreferences();
      identities.push(toggleFavorite);

      return (
        <button type="button" onClick={() => toggleFavorite('wiki:2')}>
          {String(favoriteIds.size)}
        </button>
      );
    }

    render(
      <UserPreferencesProvider initialVersion="v51">
        <IdentityProbe />
      </UserPreferencesProvider>,
    );

    const toggle = await screen.findByRole('button');
    await user.click(toggle);
    // Favorite changes rebuild the context value, but memoized card callbacks must
    // keep their identity to avoid rerendering the entire character grid.
    await waitFor(() => expect(toggle).toHaveTextContent('1'));
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveTextContent('0'));

    expect(new Set(identities).size).toBe(1);
  });
});
