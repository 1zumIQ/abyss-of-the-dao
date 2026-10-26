import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import ShareError from './error';
import ShareNotFound from './not-found';

describe('share route error states', () => {
  it('renders a share not-found recovery link', () => {
    render(<ShareNotFound />);

    expect(screen.getByText("Invalid share link")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Return to the default version" }))
      .toHaveAttribute('href', `/${DEFAULT_VERSION_KEY}`);
  });

  it('reports transient share landing errors with diagnostics and a retry action', async () => {
    const user = userEvent.setup();
    const retryMock = vi.fn();
    const error = new Error('redis unavailable');
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(<ShareError error={error} unstable_retry={retryMock} />);

    expect(screen.getByRole('alert')).toHaveTextContent("This share link cannot be opened right now");
    await user.click(await screen.findByText('Diagnostics'));
    expect(screen.getByText(/Diagnostic ID: [0-9a-f-]{36}/u)).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('render_share failed'), error);
    await user.click(screen.getByRole('button', { name: "Retry" }));
    expect(retryMock).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });
});
