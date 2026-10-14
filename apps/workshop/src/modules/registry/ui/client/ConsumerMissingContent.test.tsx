/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConsumerMissingContent } from './ConsumerMissingContent';

describe('ConsumerMissingContent', () => {
  it('offers browser guidance for unsupported verification without blaming the directory', () => {
    render(<ConsumerMissingContent unavailable failureReason="CRYPTO_ALGORITHM_UNSUPPORTED" onRetry={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/update your browser/i);
    expect(alert).toHaveTextContent(/standalone browser/i);
    expect(alert).not.toHaveTextContent("Trust configuration mismatch");
    expect(alert).not.toHaveTextContent("Wait for the site update");
  });

  it('renders checking as a busy live loading status instead of a not-found state', () => {
    render(<ConsumerMissingContent checking />);

    const status = screen.getByRole('status');
    expect(status).not.toHaveAttribute('aria-busy');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('heading', { name: "Finding public content" }))
      .toBeInTheDocument();
    expect(screen.queryByText("Public content not found"))
      .not.toBeInTheDocument();
    expect(screen.queryByText("Public directory temporarily unavailable"))
      .not.toBeInTheDocument();
  });

  it('offers an in-place retry when the public directory is unavailable', () => {
    const onRetry = vi.fn();
    const view = render(<ConsumerMissingContent checking />);

    view.rerender(<ConsumerMissingContent unavailable onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      "Public directory temporarily unavailable",
    );
    expect(screen.getByRole('heading', {
      name: "Public directory temporarily unavailable",
    })).toBeInTheDocument();
    expect(screen.getByText("The directory status cannot be verified. Retry later; refreshing the page is unnecessary."))
      .toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: "Reload public directory",
    })).toHaveAttribute('type', 'button');
    fireEvent.click(screen.getByRole('button', {
      name: "Reload public directory",
    }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', {
      name: "Back to public directory",
    })).toHaveAttribute('href', '/workshop');
  });

  it('explains a trust failure without exposing verification material', () => {
    render(
      <ConsumerMissingContent
        failureReason="DESCRIPTOR_TRUST_MISMATCH"
        unavailable
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', {
      name: "Public directory security validation failed",
    })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "directory source cannot be verified",
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('keyId');
    expect(screen.getByRole('alert')).not.toHaveTextContent('signature');
  });

  it('uses a real page heading for a settled not-found state', () => {
    render(<ConsumerMissingContent />);

    expect(screen.getByRole('heading', {
      level: 1,
      name: "Public content not found",
    })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
