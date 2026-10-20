/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  postEmbedClose,
  postEmbedError,
} from '@daoyuan/catalog/embed/ui/modal-bridge';

import WorkshopModalEntryEmbedError from './error';
import WorkshopModalEntryEmbedLoading from './loading';
import WorkshopModalEntryEmbedNotFound from './not-found';

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/catalog/embed/ui/modal-bridge')>(),
  postEmbedClose: vi.fn(),
  postEmbedError: vi.fn(),
}));

describe('Workshop modal embed states', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
    vi.mocked(postEmbedError).mockClear();
  });

  it('keeps loading and not-found surfaces closeable', () => {
    const { rerender } = render(<WorkshopModalEntryEmbedLoading />);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');

    rerender(<WorkshopModalEntryEmbedNotFound />);
    fireEvent.click(screen.getByRole('button', { name: "Close details" }));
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
    expect(vi.mocked(postEmbedError).mock.calls.flat().join(' ')).not.toContain('private');
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('registry.render_embed_entry failed'), error);
    });
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Operation：render_embed_entry/u)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
