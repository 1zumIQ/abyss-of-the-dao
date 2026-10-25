import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmbedError from './error';
import EmbedNotFound from './not-found';
import {
  postEmbedClose,
  postEmbedError,
} from '@daoyuan/content/embed/ui/modal-bridge';

vi.mock('@daoyuan/content/embed/ui/modal-bridge', () => {
  const postEmbedClose = vi.fn();
  const postEmbedError = vi.fn();
  return {
    EmbedModalBridge: ({ children, canonicalPath }: { children: React.ReactNode; canonicalPath: string }) => (
      <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
        {children}
      </div>
    ),
    postEmbedClose,
    postEmbedError,
  };
});

describe('embed route error states', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
    vi.mocked(postEmbedError).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the shared not-found page in the embed dialog and closes the embed', async () => {
    const user = userEvent.setup();

    render(<EmbedNotFound />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/not-found');
    expect(screen.getByRole('heading', { name: 'Embedded content not found' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close details' }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });

  it('reports embed errors with diagnostics, retries and closes the embed', async () => {
    const user = userEvent.setup();
    const error = new Error('boom');
    const retry = vi.fn();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<EmbedError error={error} unstable_retry={retry} />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/error');
    expect(postEmbedError).toHaveBeenCalledWith('Wiki embed failed', '/embed/error');
    await user.click(await screen.findByText('Diagnostics'));
    expect(screen.getByText(/Operation: render_embed/u)).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('render_embed failed'), error);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Close details' }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });
});
