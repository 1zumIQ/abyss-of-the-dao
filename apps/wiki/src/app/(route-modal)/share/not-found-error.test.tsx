import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import ShareError from './error';
import ShareNotFound from './not-found';

describe('share route error states', () => {
  it('renders a share not-found recovery link', () => {
    render(<ShareNotFound />);

    expect(screen.getByText("Invalid share link")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Return to the default version" }))
      .toHaveAttribute('href', `/${DEFAULT_VERSION_KEY}`);
  });

  it('renders a retry action for transient share landing errors', async () => {
    const user = userEvent.setup();
    const retryMock = vi.fn();

    render(<ShareError error={new Error('redis unavailable')} unstable_retry={retryMock} />);

    expect(screen.getByText("This share link cannot be opened right now")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Retry" }));
    expect(retryMock).toHaveBeenCalled();
  });
});
