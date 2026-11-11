import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { DomainMigrationImport } from "./DomainMigrationImport";
import { localizeMigrationError } from './messages';
import { MIGRATION_IMPORTED_STORAGE_KEY, buildMigrationCode } from '@/features/preferences/migration/preference-migration';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import { favoriteListStorageCodec, versionStorageCodec } from '@/features/preferences/preference-storage-codecs';

const replaceMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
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
  it('presents diagnostic codes in the selected locale and safely handles future codes', () => {
    expect(localizeMigrationError('invalid_migration_code_format', 'zh')).toContain('迁移码无效');
    expect(localizeMigrationError('future_internal_english_detail', 'zh')).toContain('无法完成迁移');
    expect(localizeMigrationError('future_internal_english_detail', 'zh')).not.toContain('future_internal');
  });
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
      favorites: ['wiki:139', 'wiki:251'],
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
    expect(successBanner).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Migration complete' })).toBeInTheDocument();
    expect(screen.getByLabelText("Automatic redirect countdown")).toHaveTextContent(/10 seconds/);
    expect(window.location.hash).toBe('');
    expect(readStoredFavorites()).toEqual(['wiki:139', 'wiki:251']);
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
    expect(await screen.findByRole('textbox', { name: "Migration code" })).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('shows an error for invalid hash input and writes nothing', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    window.history.replaceState(null, '', '/migrate#import=invalid+code');

    renderImporter();

    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(readStoredFavorites()).toEqual(['wiki:251']);
    expect(readStoredVersion()).toBe('v49');
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it.each([
    { input: 'invalid!', chinese: '迁移码无效', english: 'This migration code is invalid' },
    { input: ' ', chinese: '请输入迁移码', english: 'Enter a migration code' },
  ])('localizes the error for "$input" and updates it when language changes', async ({ input, chinese, english }) => {
    act(() => setClientLocale('zh'));
    const user = userEvent.setup();
    renderImporter();
    await user.type(await screen.findByRole('textbox', { name: '迁移码' }), input);
    await user.click(screen.getByRole('button', { name: '导入迁移码' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(chinese);
    act(() => setClientLocale('en'));
    expect(alert).toHaveTextContent(english);
    expect(screen.getByRole('button', { name: 'Import migration code' })).toBeEnabled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('supports manual paste import', async () => {
    const user = userEvent.setup();
    const code = expectOk(buildMigrationCode({
      favorites: ['wiki:139'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));

    renderImporter();

    await user.type(await screen.findByRole('textbox', { name: "Migration code" }), code);
    await user.click(screen.getByRole('button', { name: "Import migration code" }));

    const successBanner = await screen.findByLabelText("Migration success notice");
    expect(successBanner).toBeInTheDocument();
    expect(readStoredFavorites()).toEqual(['wiki:139']);
  });

  it('shows a persistence error and does not navigate when required writes fail', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const user = userEvent.setup();
    const code = expectOk(buildMigrationCode({
      favorites: ['wiki:139'],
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Favorites could not be saved');
    expect(screen.queryByLabelText('Migration success notice')).not.toBeInTheDocument();
    expect(readStoredFavorites()).toEqual(['wiki:251']);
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
      favorites: ['wiki:139'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));
    window.history.replaceState(null, '', `/migrate#import=${code}`);

    renderImporter();

    expect(await screen.findByLabelText("Migration success notice")).toBeInTheDocument();
    expect(readStoredFavorites()).toEqual(['wiki:139']);
  });
});
