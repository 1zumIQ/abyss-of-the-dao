import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { MIGRATION_DISMISS_SESSION_KEY, MIGRATION_STARTED_STORAGE_KEY, decodeMigrationCode } from '@/features/preferences/migration/preference-migration';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { DomainMigrationBannerContent } from "./DomainMigrationBanner";

function renderBanner(options: {
  currentOrigin?: string;
  canonicalOrigin?: string;
  legacyOrigins?: string;
  returnPath?: string;
  navigate?: (url: string) => void;
  writeClipboard?: (text: string) => Promise<void>;
} = {}) {
  return render(
    <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
      <DomainMigrationBannerContent
        canonicalOrigin={options.canonicalOrigin ?? 'https://new.example'}
        currentOrigin={options.currentOrigin ?? 'https://old.example'}
        legacyOrigins={options.legacyOrigins ?? 'https://old.example'}
        returnPath={options.returnPath ?? '/v52'}
        navigate={options.navigate}
        writeClipboard={options.writeClipboard}
      />
    </UserPreferencesProvider>,
  );
}

describe('DomainMigrationBanner', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('appears only on configured legacy origins', async () => {
    renderBanner({ currentOrigin: 'https://new.example' });

    await waitFor(() => {
      expect(screen.queryByLabelText("Old domain migration notice")).not.toBeInTheDocument();
    });
  });

  it('hides for the current session when dismissed', async () => {
    const user = userEvent.setup();
    renderBanner();

    expect(await screen.findByLabelText("Old domain migration notice")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Later" }));

    expect(screen.queryByLabelText("Old domain migration notice")).not.toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem(MIGRATION_DISMISS_SESSION_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: true,
    });
  });

  it('exports favorites to a canonical hash import URL', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['韩立', '林若悠']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderBanner({ navigate, returnPath: '/v49/characters/%E9%9F%A9%E7%AB%8B?portrait=female' });

    expect(await screen.findByText("Old domain")).toBeInTheDocument();
    expect(screen.getByText("Migrate favorites and version")).toBeInTheDocument();
    expect(screen.getByRole('group', { name: "Migration actions" })).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /Migrate favorites and visit the new site/ }));

    expect(navigate).toHaveBeenCalledTimes(1);
    const destination = navigate.mock.calls[0][0] as string;
    expect(destination).toMatch(/^https:\/\/new\.example\/migrate#import=/);
    const code = destination.split('#import=')[1];
    expect(decodeMigrationCode(code)).toMatchObject({
      ok: true,
      value: {
        favorites: ['wiki:139', 'wiki:2'],
        defaultVersion: 'v49',
        returnTo: '/v49/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      },
    });
    expect(JSON.parse(window.localStorage.getItem(MIGRATION_STARTED_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: expect.any(String),
    });
  });

  it('copies the same migration payload used by hash import', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['韩立']));
    const user = userEvent.setup();
    const copiedCodes: string[] = [];
    const writeClipboard = vi.fn(async (text: string) => {
      copiedCodes.push(text);
    });

    renderBanner({ writeClipboard });

    await user.click(await screen.findByRole('button', { name: /Copy migration code/ }));

    expect(writeClipboard).toHaveBeenCalledTimes(1);
    const code = copiedCodes[0];
    expect(code).toBeDefined();
    expect(decodeMigrationCode(code)).toMatchObject({
      ok: true,
      value: {
        favorites: ['wiki:139'],
        returnTo: '/v52',
      },
    });
    await screen.findByRole('status');

    const manualImportLink = screen.getByRole('link', { name: 'https://new.example/migrate' });
    expect(manualImportLink).toHaveAttribute('href', 'https://new.example/migrate');
  });

  it('keeps the migration destination clickable when clipboard copying is blocked', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['韩立']));
    const user = userEvent.setup();
    const writeClipboard = vi.fn(async () => {
      throw new Error('clipboard denied');
    });

    renderBanner({ writeClipboard });

    await user.click(await screen.findByRole('button', { name: /Copy migration code/ }));

    await screen.findByRole('status');

    const manualImportLink = screen.getByRole('link', { name: 'https://new.example/migrate' });
    expect(manualImportLink).toHaveAttribute('href', 'https://new.example/migrate');

    const manualCodeInput = screen.getByRole('textbox', { name: "Migration code" }) as HTMLTextAreaElement;
    expect(manualCodeInput.value).not.toBe('');
  });

  it('refuses oversized payloads before navigating', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 2,
      data: Array.from({ length: 51 }, (_, index) => `wiki:${index + 1}`),
    }));
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderBanner({ navigate });

    await user.click(await screen.findByRole('button', { name: /Migrate favorites and visit the new site/ }));

    expect(navigate).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent(/favorites exceed the transfer limit/);
  });

  it('uses downgraded reminder actions after migration was started', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['韩立']));
    window.localStorage.setItem(MIGRATION_STARTED_STORAGE_KEY, '2026-07-02T00:00:00.000Z');
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderBanner({ navigate, returnPath: '/v52/characters/%E9%9F%A9%E7%AB%8B' });

    expect(await screen.findByRole('button', { name: /Visit the new site/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Migrate favorites again/ })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(MIGRATION_STARTED_STORAGE_KEY) ?? 'null')).toEqual({
      schemaVersion: 1,
      data: '2026-07-02T00:00:00.000Z',
    });

    await user.click(screen.getByRole('button', { name: /Visit the new site/ }));

    expect(navigate).toHaveBeenCalledWith('https://new.example/v52/characters/%E9%9F%A9%E7%AB%8B');
  });

  it('does not treat the current app default version alone as migratable data', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify(DEFAULT_VERSION_KEY));

    renderBanner();

    expect(await screen.findByRole('button', { name: /Visit the new site/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy migration code/ })).not.toBeInTheDocument();
  });

  it('navigates directly to the canonical site when no favorites exist', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderBanner({ navigate, returnPath: '/v49' });

    await user.click(await screen.findByRole('button', { name: /Visit the new site/ }));

    expect(screen.queryByRole('button', { name: /Copy migration code/ })).not.toBeInTheDocument();
    expect(navigate).toHaveBeenCalledWith('https://new.example/v49');
    expect(window.localStorage.getItem(MIGRATION_STARTED_STORAGE_KEY)).toBeNull();
  });
});
