import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmbedError from './error';
import EmbedNotFound from './not-found';
import {
  postEmbedClose,
  postEmbedError,
} from '@daoyuan/catalog/embed/ui/modal-bridge';

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', () => {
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

  it('renders a click-anywhere close surface for embed 404 pages', async () => {
    const user = userEvent.setup();

    render(<EmbedNotFound />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/not-found');
    await user.click(screen.getByRole('button', { name: "Close embedded window" }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });

  it('renders a click-anywhere close surface for embed error pages', async () => {
    const user = userEvent.setup();
    const error = new Error('boom');
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<EmbedError error={error} unstable_retry={vi.fn()} />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/error');
    expect(consoleErrorSpy).toHaveBeenCalledWith(error);
    expect(postEmbedError).toHaveBeenCalledWith('Wiki embed failed', '/embed/error');
    await user.click(screen.getByRole('button', { name: "Close embedded window" }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });
});
