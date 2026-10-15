import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { DomainMigrationImport } from './DomainMigrationImport';
import {
  MIGRATION_IMPORTED_STORAGE_KEY,
  buildMigrationCode,
} from '@/modules/catalog/preferences/migration';
import {
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  favoriteListStorageCodec,
  versionStorageCodec,
} from '@/modules/catalog/preferences/domain';

const replaceMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ replace: replaceMock }),
}); });

function expectOk<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function renderImporter() {
  return render(
    <LocaleProvider>
      <UserPreferencesProvider initialVersion="v51">
        <DomainMigrationImport />
      </UserPreferencesProvider>
    </LocaleProvider>,
  );
}

function readStoredFavorites(): string[] {
  const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
  return raw ? favoriteListStorageCodec.decodeJson(raw).data : [];
}

function readStoredVersion(): string | null {
  const raw = window.localStorage.getItem(VERSION_STORAGE_KEY);
  return raw ? versionStorageCodec.decodeJson(raw).data : null;
}

describe('DomainMigrationImport', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/migrate');
    document.cookie = 'default-version=; path=/; max-age=0; SameSite=Lax';
  });

  afterEach(() => {
    act(() => setClientLocale('en'));
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('imports hash payloads, clears the hash, and navigates after the success state', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const code = expectOk(buildMigrationCode({
      favorites: ['韩立', '乔梦玉'],
      defaultVersion: 'v52',
      returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));
    window.history.replaceState(null, '', `/migrate#import=${code}`);

    renderImporter();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const successBanner = screen.getByLabelText("Migration success notice");
    expect(successBanner).toHaveTextContent(/Favorites transferred: 2/);
    expect(screen.getByRole('heading', { name: 'Migration complete' })).toBeInTheDocument();
    expect(screen.queryByText(/import your favorites automatically/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Automatic redirect countdown")).toHaveTextContent(/10 seconds/);
    expect(window.location.hash).toBe('');
    expect(readStoredFavorites()).toEqual(['韩立', '乔梦玉']);
    expect(readStoredVersion()).toBe('v52');
    expect(document.cookie).toContain('default-version=v52');
    expect(JSON.parse(window.localStorage.getItem(MIGRATION_IMPORTED_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: expect.any(String),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByLabelText("Automatic redirect countdown")).toHaveTextContent(/9 seconds/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(replaceMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8800);
    });

    expect(replaceMock).toHaveBeenCalledWith('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');
  });

  it('shows the paste form when no hash import is present', async () => {
    renderImporter();

    expect(await screen.findByRole("heading", { name: "Import favorites from the old domain" })).toBeInTheDocument();
    expect(screen.getByText("Manual import")).toBeInTheDocument();
    expect(screen.getByText(/import your favorites automatically/)).toBeInTheDocument();
    expect(screen.queryByLabelText('迁移说明')).not.toBeInTheDocument();
    expect(screen.queryByText('不经过服务器')).not.toBeInTheDocument();
    expect(screen.queryByText('合并收藏')).not.toBeInTheDocument();
    expect(screen.queryByText('重复导入安全')).not.toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: "Migration code" })).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('shows an error for invalid hash input and writes nothing', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    window.history.replaceState(null, '', '/migrate#import=invalid+code');

    renderImporter();

    expect(await screen.findByRole('alert')).toHaveTextContent(/migration code is invalid/);
    expect(readStoredFavorites()).toEqual(['乔梦玉']);
    expect(readStoredVersion()).toBe('v49');
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('shows migration errors in the active language and updates them when language changes', async () => {
    act(() => setClientLocale('zh'));
    const user = userEvent.setup();
    renderImporter();
    await user.type(await screen.findByRole('textbox', { name: '迁移码' }), 'invalid!');
    await user.click(screen.getByRole('button', { name: '导入迁移码' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/请从旧站重新复制/);
    act(() => setClientLocale('en'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Copy it again from the old site/);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('supports manual paste import', async () => {
    const user = userEvent.setup();
    const code = expectOk(buildMigrationCode({
      favorites: ['韩立'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));

    renderImporter();

    await user.type(await screen.findByRole('textbox', { name: "Migration code" }), code);
    await user.click(screen.getByRole('button', { name: "Import migration code" }));

    const successBanner = await screen.findByLabelText("Migration success notice");
    expect(successBanner).toHaveTextContent(/Favorites transferred: 1/);
    expect(readStoredFavorites()).toEqual(['韩立']);
  });

  it('shows a persistence error and does not navigate when required writes fail', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const user = userEvent.setup();
    const code = expectOk(buildMigrationCode({
      favorites: ['韩立'],
      defaultVersion: 'v52',
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));

    renderImporter();
    await screen.findByRole('textbox', { name: "Migration code" });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    await user.type(screen.getByRole('textbox', { name: "Migration code" }), code);
    await user.click(screen.getByRole('button', { name: "Import migration code" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Favorites could not be saved/);
    expect(readStoredFavorites()).toEqual(['乔梦玉']);
    expect(readStoredVersion()).toBe('v49');
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('does not fail when the best-effort import marker cannot be written', async () => {
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(this: Storage, key: string, value: string) {
      if (key === MIGRATION_IMPORTED_STORAGE_KEY) {
        throw new Error('marker failed');
      }
      return originalSetItem.call(this, key, value);
    });
    const code = expectOk(buildMigrationCode({
      favorites: ['韩立'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));
    window.history.replaceState(null, '', `/migrate#import=${code}`);

    renderImporter();

    expect(await screen.findByLabelText("Migration success notice")).toHaveTextContent(/Favorites transferred: 1/);
    expect(readStoredFavorites()).toEqual(['韩立']);
  });
});
