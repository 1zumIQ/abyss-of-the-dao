import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
    <UserPreferencesProvider initialVersion="v51">
      <DomainMigrationImport />
    </UserPreferencesProvider>,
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

    const successBanner = screen.getByLabelText('迁移成功提示');
    expect(successBanner).toHaveClass('c-domain-migration-banner');
    expect(successBanner).toHaveTextContent('已迁移 2 个收藏');
    expect(screen.getByLabelText('自动跳转倒计时')).toHaveTextContent('10 秒后进入');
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

    expect(screen.getByLabelText('自动跳转倒计时')).toHaveTextContent('9 秒后进入');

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

    expect(await screen.findByText('迁移控制台')).toBeInTheDocument();
    expect(screen.getByText('手动导入')).toBeInTheDocument();
    expect(screen.getByText('自动导入会在打开迁移链接后立即执行。')).toBeInTheDocument();
    expect(screen.queryByLabelText('迁移说明')).not.toBeInTheDocument();
    expect(screen.queryByText('不经过服务器')).not.toBeInTheDocument();
    expect(screen.queryByText('合并收藏')).not.toBeInTheDocument();
    expect(screen.queryByText('重复导入安全')).not.toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: '迁移码' })).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('shows an error for invalid hash input and writes nothing', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    window.history.replaceState(null, '', '/migrate#import=invalid+code');

    renderImporter();

    expect(await screen.findByRole('alert')).toHaveTextContent('迁移码格式无效');
    expect(readStoredFavorites()).toEqual(['乔梦玉']);
    expect(readStoredVersion()).toBe('v49');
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

    await user.type(await screen.findByRole('textbox', { name: '迁移码' }), code);
    await user.click(screen.getByRole('button', { name: '导入迁移码' }));

    const successBanner = await screen.findByLabelText('迁移成功提示');
    expect(successBanner).toHaveClass('c-domain-migration-banner');
    expect(successBanner).toHaveTextContent('已迁移 1 个收藏');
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
    await screen.findByRole('textbox', { name: '迁移码' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    await user.type(screen.getByRole('textbox', { name: '迁移码' }), code);
    await user.click(screen.getByRole('button', { name: '导入迁移码' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('浏览器没有保存迁移数据');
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

    expect(await screen.findByLabelText('迁移成功提示')).toHaveTextContent('已迁移 1 个收藏');
    expect(readStoredFavorites()).toEqual(['韩立']);
  });
});
