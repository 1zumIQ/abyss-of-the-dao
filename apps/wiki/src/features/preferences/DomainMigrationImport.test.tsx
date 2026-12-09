import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { DomainMigrationImport } from "./DomainMigrationImport";
import { localizeMigrationError } from './messages';
import { MIGRATION_IMPORTED_STORAGE_KEY, buildMigrationCode } from '@/features/preferences/migration/preference-migration';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import { favoriteListStorageCodec, versionStorageCodec } from '@/features/preferences/preference-storage-codecs';

const replaceMock = vi.hoisted(() => vi.fn());
const clock = installEffectTestClock();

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
    <clock.Provider>
      <LocaleProvider>
        <UserPreferencesProvider initialVersion="v51">
          <DomainMigrationImport />
        </UserPreferencesProvider>
      </LocaleProvider>
    </clock.Provider>,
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
    expect(localizeMigrationError('future_internal_english_detail', 'zh')).toContain('迁移失败');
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
    vi.restoreAllMocks();
  });

  it('imports hash payloads, clears the hash, and navigates after the success state', async () => {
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

    const successBanner = await screen.findByLabelText("Migration success notice");
    expect(successBanner).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Migration complete' })).toBeInTheDocument();
    expect(screen.getByLabelText("Automatic redirect countdown")).toHaveTextContent(/10 seconds/);
    expect(window.location.hash).toBe('');
    // The preferences provider persists its own state after the banner renders; wait for what it settles on.
    await waitFor(() => {
      expect(readStoredFavorites()).toEqual(['wiki:139', 'wiki:251']);
      expect(readStoredVersion()).toBe('v52');
      expect(document.cookie).toContain('default-version=v52');
    });
    expect(JSON.parse(window.localStorage.getItem(MIGRATION_IMPORTED_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: expect.any(String),
    });

    await clock.advance('1 second');

    expect(screen.getByLabelText("Automatic redirect countdown")).toHaveTextContent(/9 seconds/);

    await clock.advance('200 millis');

    expect(replaceMock).not.toHaveBeenCalled();

    await clock.advance('8800 millis');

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
    await waitFor(() => {
      expect(readStoredFavorites()).toEqual(['wiki:251']);
      expect(readStoredVersion()).toBe('v49');
    });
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
    await user.click(screen.getByRole('button', { name: '导入' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(chinese);
    act(() => setClientLocale('en'));
    expect(alert).toHaveTextContent(english);
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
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
    await user.click(screen.getByRole('button', { name: "Import" }));

    const successBanner = await screen.findByLabelText("Migration success notice");
    expect(successBanner).toBeInTheDocument();
    await waitFor(() => expect(readStoredFavorites()).toEqual(['wiki:139']));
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
    await user.click(screen.getByRole('button', { name: "Import" }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Favorites could not be saved');
    expect(screen.queryByLabelText('Migration success notice')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(readStoredFavorites()).toEqual(['wiki:251']);
      expect(readStoredVersion()).toBe('v49');
    });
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
    await waitFor(() => expect(readStoredFavorites()).toEqual(['wiki:139']));
  });
});
