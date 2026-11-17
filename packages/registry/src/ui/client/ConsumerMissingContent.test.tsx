/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { renderToStaticMarkup } from 'react-dom/server';

import { registryMessages } from '@daoyuan/registry/messages';

import { ConsumerMissingContent } from './ConsumerMissingContent';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

/** Start the site preloader the way every document load does, then hydrate the root layout's overlay. */
function startDocumentEntrance() {
  const markup = renderToStaticMarkup(<AppEntranceBootstrap />);
  new Function(new DOMParser().parseFromString(markup, 'text/html').querySelector('script')?.textContent ?? '')();
  render(<AppEntranceOverlay brand="Daoyuan" label="Loading Daoyuan Workshop" stages={STAGES} />);
}

/** App stylesheets select on this <html> attribute, so its values are a cross-package contract. */
const appEntrance = () => document.documentElement.getAttribute('data-app-entrance');

describe('ConsumerMissingContent', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-app-entrance');
    document.documentElement.removeAttribute('style');
  });

  describe('while checking', () => {
    it('keeps the site preloader up', async () => {
      startDocumentEntrance();
      render(<ConsumerMissingContent checking />);
      await flushPendingUpdates();

      expect(appEntrance()).toBe('pending');
    });

    it('announces the directory loading status and nothing settled', () => {
      render(<ConsumerMissingContent checking />);

      expect(screen.getByRole('status')).toHaveTextContent(t('arranging_directory_content'));
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('when the directory is unavailable', () => {
    it('dismisses the site preloader and offers its retry', async () => {
      startDocumentEntrance();
      const view = render(<ConsumerMissingContent checking />);
      await flushPendingUpdates();

      view.rerender(<ConsumerMissingContent unavailable onRetry={vi.fn()} />);
      await flushPendingUpdates();

      expect(appEntrance()).toBe('dismissed');
      expect(screen.getByRole('button', { name: t('reload_public_directory') })).toBeInTheDocument();
    });

    it('alerts with a heading naming the outage', () => {
      render(<ConsumerMissingContent unavailable onRetry={vi.fn()} />);

      expect(screen.getByRole('alert')).toHaveTextContent(t('public_directory_temporarily_unavailable'));
      expect(screen.getByRole('heading', { name: t('public_directory_temporarily_unavailable') })).toBeInTheDocument();
    });

    it('reloads the directory in place', () => {
      const onRetry = vi.fn();
      render(<ConsumerMissingContent unavailable onRetry={onRetry} />);
      const reload = screen.getByRole('button', { name: t('reload_public_directory') });

      fireEvent.click(reload);

      // A plain button, so retrying never submits an enclosing form.
      expect(reload).toHaveAttribute('type', 'button');
      expect(onRetry).toHaveBeenCalledOnce();
    });

    it('links back to the directory', () => {
      render(<ConsumerMissingContent unavailable onRetry={vi.fn()} />);

      expect(screen.getByRole('link', { name: t('back_to_public_directory') })).toHaveAttribute('href', '/workshop');
    });

    it('offers browser guidance for unsupported verification without blaming the directory', () => {
      render(<ConsumerMissingContent unavailable failureReason="CRYPTO_ALGORITHM_UNSUPPORTED" onRetry={vi.fn()} />);

      expect(screen.getByRole('heading', { name: t('registryVerificationUnsupportedTitle') })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(t('registryVerificationUnsupportedDescription'));
      expect(screen.queryByRole('heading', { name: t('public_directory_temporarily_unavailable') })).not.toBeInTheDocument();
    });

    it('explains a trust failure without exposing verification material', () => {
      render(<ConsumerMissingContent failureReason="DESCRIPTOR_TRUST_MISMATCH" unavailable onRetry={vi.fn()} />);

      expect(screen.getByRole('heading', { name: t('public_directory_security_validation_failed') })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(t('public_directory_security_validation_failed'));
    });
  });

  it('uses a real page heading for a settled not-found state', () => {
    render(<ConsumerMissingContent />);

    expect(screen.getByRole('heading', { level: 1, name: t('public_content_not_found') })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
