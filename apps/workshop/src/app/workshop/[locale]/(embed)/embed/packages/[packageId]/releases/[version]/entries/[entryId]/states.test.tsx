/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  postEmbedClose,
  postEmbedError,
} from '@daoyuan/modal/embed/ui/modal-bridge';

import { translate } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';
import { messages } from '@/app/workshop/_lib/application-messages';

import WorkshopModalEntryEmbedError from './error';
import WorkshopModalEntryEmbedLoading from './loading';
import WorkshopModalEntryEmbedNotFound from './not-found';

vi.mock('@daoyuan/modal/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/modal/embed/ui/modal-bridge')>(),
  postEmbedClose: vi.fn(),
  postEmbedError: vi.fn(),
}));

describe('Workshop modal embed states', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
    vi.mocked(postEmbedError).mockClear();
  });

  it('marks the loading surface busy', () => {
    render(<WorkshopModalEntryEmbedLoading />);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
  });

  it('closes the host modal from the not-found surface', () => {
    render(<WorkshopModalEntryEmbedNotFound />);
    fireEvent.click(screen.getByRole('button', { name: translate(modalMessages, 'en', 'closeDetails') }));
    expect(postEmbedClose).toHaveBeenCalledOnce();
  });

  it('reports a fixed bounded error with diagnostics and keeps retry available', async () => {
    const retry = vi.fn();
    const error = new Error('private Registry locator');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<WorkshopModalEntryEmbedError error={error} unstable_retry={retry} />);

    await waitFor(() => {
      expect(postEmbedError).toHaveBeenCalledWith(
        'Workshop embed failed',
        '/workshop/embed/error',
      );
    });
    expect(vi.mocked(postEmbedError).mock.calls.flat().join(' ')).not.toContain(error.message);
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('registry.render_embed_entry failed'), error);
    });
    // The shared diagnostics catalog is private to @daoyuan/ui.
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Operation: render_embed_entry/u)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: translate(messages, 'en', 'workshopembedaccessgate.tryAgain') }));
    expect(retry).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
