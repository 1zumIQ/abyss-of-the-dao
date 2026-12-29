/** @vitest-environment jsdom */

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { reportWorkshopClientFailure, setWorkshopClientRemoteReporter, workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';
import { translate } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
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

    it('copies and sends the failure the session recorded, with the facts its event carries', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const serverFailureId = '6f1d2c3b-4a59-4e68-8d7c-1b2a3c4d5e6f';
      // As the session records a snapshot failure.
      const error = new WorkshopRegistrySnapshotUnavailableError('INDEX_TRANSFER_INTERRUPTED');
      error.stage = 'index-read';
      const context = { subsystem: 'registry', operation: 'load_consumer_snapshot', failureId: serverFailureId } as const;
      reportWorkshopClientFailure(error, context, { logToConsole: false });
      const failure = workshopClientFailureDetails(error, context);
      render(<DiagnosticsUploadAvailability available>
        <ConsumerMissingContent failure={failure} failureReason={error.reason} unavailable onRetry={vi.fn()} />
      </DiagnosticsUploadAvailability>);
      // The disclosure's words and the report's labels have no exported catalog; the labels are support's fixed format.
      fireEvent.click(screen.getByText(diagnosticsMessages.en.diagnostics, { selector: 'summary' }));

      const report = screen.getByText(/Diagnostic ID:/u);
      for (const line of [
        `Diagnostic ID: ${serverFailureId}`, 'Operation: load_consumer_snapshot', 'Stage: index-read',
        'Reason: INDEX_TRANSFER_INTERRUPTED', 'Component: registry_snapshot',
        'Code: WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE',
      ]) expect(report).toHaveTextContent(line);

      await act(async () => { fireEvent.click(screen.getByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically })); });
      await act(async () => { await Promise.resolve(); });

      expect(reporter.reports).toHaveLength(1);
      expect(reporter.reports[0]?.failure).toMatchObject({
        failureId: serverFailureId, operation: 'load_consumer_snapshot', stage: 'index-read',
        fault: { component: 'registry_snapshot', reason: 'INDEX_TRANSFER_INTERRUPTED', stage: 'index-read' },
      });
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
