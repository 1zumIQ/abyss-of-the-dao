/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { renderToStaticMarkup } from 'react-dom/server';

import { ConsumerMissingContent } from './ConsumerMissingContent';

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

/** Start the site preloader the way every document load does, then hydrate the root layout's overlay. */
function startDocumentEntrance() {
  const markup = renderToStaticMarkup(<AppEntranceBootstrap />);
  new Function(new DOMParser().parseFromString(markup, 'text/html').querySelector('script')?.textContent ?? '')();
  render(<AppEntranceOverlay brand="Daoyuan" label="Loading Daoyuan Workshop" stages={STAGES} />);
}

describe('ConsumerMissingContent', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-app-entrance');
    document.documentElement.removeAttribute('style');
  });

  it('keeps the site preloader up while checking, then reveals an unavailable directory with its retry', async () => {
    startDocumentEntrance();
    const view = render(<ConsumerMissingContent checking />);
    await flushPendingUpdates();
    // App stylesheets select on this <html> attribute, so its values are a cross-package contract.
    expect(document.documentElement.getAttribute('data-app-entrance')).toBe('pending');

    view.rerender(<ConsumerMissingContent unavailable onRetry={vi.fn()} />);
    await flushPendingUpdates();
    expect(document.documentElement.getAttribute('data-app-entrance')).toBe('dismissed');
    expect(screen.getByRole('button', { name: 'Reload public directory' })).toBeInTheDocument();
  });

  it('offers browser guidance for unsupported verification without blaming the directory', () => {
    render(<ConsumerMissingContent unavailable failureReason="CRYPTO_ALGORITHM_UNSUPPORTED" onRetry={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/up-to-date browser/i);
    expect(alert).toHaveTextContent(/HTTPS/i);
  });

  it('renders checking as the directory loading status without the old text placeholder', () => {
    render(<ConsumerMissingContent checking />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent("Arranging directory content");
    expect(screen.queryByRole('heading', { name: "Finding public content" }))
      .not.toBeInTheDocument();
    expect(screen.queryByText("Looking for this content."))
      .not.toBeInTheDocument();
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
      name: "Directory verification failed",
    })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Directory verification failed",
    );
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
