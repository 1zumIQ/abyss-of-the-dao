import { favoriteStorageMessages } from '@/features/preferences/messages';
import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@daoyuan/ui/toast';

import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { FAVORITES_STORAGE_KEY } from '@/features/preferences/preferences';
import { encodeFavoriteListPreference } from '@/features/preferences/preference-storage-codecs';

import { FavoriteStorageNotice } from "./FavoriteStorageNotice";

function renderNotice() {
  return render(
    <ToastProvider>
      <UserPreferencesProvider initialVersion="v51">
        <FavoriteStorageNotice />
      </UserPreferencesProvider>
    </ToastProvider>,
  );
}

describe('FavoriteStorageNotice', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('stays silent while stored favorites are readable', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, encodeFavoriteListPreference(['wiki:2']));

    renderNotice();

    await waitFor(() => expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).not.toBeNull());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps unreadable favorites until the user replaces them', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, 'not json');

    renderNotice();

    expect(await screen.findByRole('alert')).toHaveTextContent('Saved favorites could not be read');
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe('not json');
    const toast = screen.getByRole('alertdialog', { hidden: true });

    await user.click(within(toast).getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics, hidden: true }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Reason: storage.unreadable.malformed-json'));
    expect(writeText.mock.calls[0]?.[0]).not.toContain('not json');

    await user.click(within(toast).getByRole('button', { name: favoriteStorageMessages.en.replaceSaved, hidden: true }));

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([]));
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    });
  });

  it('copies the canonical storage report without stored content or a diagnostic ID', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, 'not json');
    renderNotice();
    await screen.findByRole('alert');

    await user.click(within(screen.getByRole('alertdialog', { hidden: true }))
      .getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics, hidden: true }));

    const report = String(writeText.mock.calls[0]?.[0]);
    // 'not json' is 8 UTF-8 bytes.
    expect(report.split('\n')).toEqual(expect.arrayContaining([
      'App: wiki',
      expect.stringMatching(/^Time \(UTC\): \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u),
      'Operation: read_favorites',
      'Stored bytes: 8',
      'Saved favorites: kept',
    ]));
    expect(report).not.toContain('Diagnostic ID');
  });

  it('offers a reload, not a replacement, for favorites saved by a newer version', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({ schemaVersion: 9, data: [] }));

    renderNotice();

    expect(await screen.findByRole('alert')).toHaveTextContent(favoriteStorageMessages.en.futureVersionDescription);
    const toast = screen.getByRole('alertdialog', { hidden: true });
    expect(within(toast).getByRole('button', { name: 'Reload', hidden: true })).toBeInTheDocument();
    expect(within(toast).queryByRole('button', { name: favoriteStorageMessages.en.replaceSaved, hidden: true })).not.toBeInTheDocument();
  });
});
