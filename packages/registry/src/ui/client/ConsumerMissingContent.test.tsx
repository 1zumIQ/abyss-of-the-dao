/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { reportWorkshopClientFailure, setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { rememberSnapshotFailureUpload } from '@daoyuan/registry/client/snapshot-failure-upload';
import { translate } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload';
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

/** Lets the entrance judge the committed readiness reports, which it does on a microtask after the effects. */
const settleEntrance = () => act(async () => {});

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
      await settleEntrance();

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
      await settleEntrance();

      view.rerender(<ConsumerMissingContent unavailable onRetry={vi.fn()} />);
      await settleEntrance();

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

    it('copies the canonical report, with no send for a failure the session no longer knows', () => {
      const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
      render(<DiagnosticsUploadAvailability available>
        <ConsumerMissingContent failureId={failureId} failureReason="INDEX_SOURCE_UNAVAILABLE" unavailable onRetry={vi.fn()} />
      </DiagnosticsUploadAvailability>);

      // The disclosure's words and the report's labels have no exported catalog; the labels are support's fixed format.
      fireEvent.click(screen.getByText('Diagnostics', { selector: 'summary' }));

      const report = screen.getByText(/Diagnostic ID:/u);
      expect(report).toHaveTextContent(`Diagnostic ID: ${failureId}`);
      expect(report).toHaveTextContent('Reason: INDEX_SOURCE_UNAVAILABLE');
      expect(report).toHaveTextContent('Code: WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('sends the failure the session reported under the ID the report shows', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const serverFailureId = '6f1d2c3b-4a59-4e68-8d7c-1b2a3c4d5e6f';
      // As the session records a snapshot failure: report it, then keep its send for the panel.
      const failure = new Error('snapshot unavailable');
      const context = { subsystem: 'registry', operation: 'load_consumer_snapshot', failureId: serverFailureId } as const;
      reportWorkshopClientFailure(failure, context, { logToConsole: false });
      const failureId = rememberSnapshotFailureUpload(failure, context);
      render(<DiagnosticsUploadAvailability available>
        <ConsumerMissingContent failureId={failureId} failureReason="INDEX_SOURCE_UNAVAILABLE" unavailable onRetry={vi.fn()} />
      </DiagnosticsUploadAvailability>);
      fireEvent.click(screen.getByText('Diagnostics', { selector: 'summary' }));

      await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'Diagnostics' })); });
      await act(async () => { await Promise.resolve(); });

      expect(failureId).toBe(serverFailureId);
      expect(reporter.reports).toHaveLength(1);
      expect(reporter.reports[0]?.failure).toMatchObject({ failureId, operation: 'load_consumer_snapshot' });
      cleanup();
      writeErrorReportingPreference(false);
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
