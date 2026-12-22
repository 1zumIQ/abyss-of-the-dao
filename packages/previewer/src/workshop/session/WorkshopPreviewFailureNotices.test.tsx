/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { cleanup } from '@testing-library/react';

import { presentTestPreviewMessage } from '../../../testing/registry-presentation';
import type { WorkshopPreviewUiMessage } from './failure-messages';
import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';

type Props = Parameters<typeof WorkshopPreviewFailureNotices>[0];

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });
const close = translate(uiMessages, 'en', 'close');

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
const actionFailureId = '725f2d27-bf41-4b29-9e11-dc02b01b9794';
const cardInvalid = { kind: 'text', key: 'cardInvalid' } as const;
/** The test presenter names a Registry failure by its reason. */
const REGISTRY_REASON = 'INDEX_SOURCE_UNAVAILABLE';
const importFailed = presentTestPreviewMessage(cardInvalid, 'en');

const idle = { status: 'idle', source: null, error: null } as const;
const available = { status: 'available', source: 'current', error: null } as const;
const registryError = {
  code: 'registry-unavailable', category: 'registry', message: { kind: 'registry', reason: REGISTRY_REASON },
  retryable: true, stage: null,
} as const;
const unavailable = { status: 'unavailable', source: null, error: { ...registryError, failureId } } as const;
const actionError = { code: 'card-invalid', category: 'input', message: cardInvalid, retryable: false, stage: null } as const;

function notices(registry: Props['registry'], action: Props['actionError']) {
  return <WorkshopPreviewFailureNotices actionError={action} presentMessage={presentTestPreviewMessage} registry={registry} />;
}

function toast() {
  return screen.queryByRole('alertdialog', { hidden: true });
}

function dismiss() {
  fireEvent.click(within(toast()!).getByLabelText(close));
}

afterEach(() => vi.unstubAllGlobals());

describe('Workshop preview failure feedback', () => {
  it('shows nothing while nothing has failed', () => {
    renderWithNotices(notices(idle, null));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toast()).not.toBeInTheDocument();
  });

  it('keeps both asynchronous failures discoverable in one warning', () => {
    renderWithNotices(notices(unavailable, { ...actionError, failureId: actionFailureId }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(REGISTRY_REASON);
    expect(alert).toHaveTextContent(importFailed);
  });

  it('copies both failures’ IDs and codes', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    renderWithNotices(notices(unavailable, { ...actionError, failureId: actionFailureId }));
    // The copy button's name belongs to @daoyuan/ui's diagnostics catalog, which the package keeps private.
    await act(async () => {
      fireEvent.click(within(toast()!).getByRole('button', { name: 'Copy error', hidden: true }));
    });
    expect(writeText).toHaveBeenCalledOnce();
    const copied = writeText.mock.calls[0]![0];
    for (const detail of [failureId, 'registry-unavailable', actionFailureId, 'card-invalid']) expect(copied).toContain(detail);
  });

  describe('per-failure send', () => {
    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
    });

    it('sends the reported failure from the warning when the deployment can report', async () => {
      const upload = vi.fn(async () => 'sent' as const);
      // The toast host sits above the app's tree; the notice reads availability where it is mounted.
      render(<ToastProvider><DiagnosticsUploadAvailability available>
        {notices(idle, { ...actionError, details: { failureId: actionFailureId, upload } })}
      </DiagnosticsUploadAvailability></ToastProvider>);

      await act(async () => { fireEvent.click(within(toast()!).getByRole('switch', { name: 'Diagnostics', hidden: true })); });
      await act(async () => { await Promise.resolve(); });

      expect(upload).toHaveBeenCalledOnce();
    });

    it('sends both failures of one warning once, however often it re-renders', async () => {
      writeErrorReportingPreference(true);
      const registryUpload = vi.fn(async () => 'sent' as const);
      const actionUpload = vi.fn(async () => 'sent' as const);
      const registry = { ...unavailable, error: { ...unavailable.error, details: { failureId, upload: registryUpload } } };
      const action = { ...actionError, details: { failureId: actionFailureId, upload: actionUpload } };
      const warning = (presentMessage: Props['presentMessage']) => (
        <ToastProvider><DiagnosticsUploadAvailability available>
          <WorkshopPreviewFailureNotices actionError={action} presentMessage={presentMessage} registry={registry} />
        </DiagnosticsUploadAvailability></ToastProvider>
      );
      const view = render(warning(presentTestPreviewMessage));
      await act(async () => { await Promise.resolve(); });

      // A new presenter redraws the warning around the same failures.
      view.rerender(warning((message, locale) => presentTestPreviewMessage(message, locale)));
      await act(async () => { await Promise.resolve(); });

      expect(registryUpload).toHaveBeenCalledOnce();
      expect(actionUpload).toHaveBeenCalledOnce();
      // The switch's status names the delivery in @daoyuan/ui's private catalog.
      expect(within(toast()!).getByText(/^Sent\./u)).toBeInTheDocument();
    });

    it('offers no switch when the deployment cannot report', () => {
      renderWithNotices(notices(idle, { ...actionError, details: { failureId: actionFailureId, upload: async () => 'sent' as const } }));

      expect(within(toast()!).queryByRole('switch', { hidden: true })).not.toBeInTheDocument();
    });
  });

  it('clears the warning when both failures recover', () => {
    const view = renderWithNotices(notices(unavailable, actionError));
    view.rerender(notices(idle, null));
    expect(toast()).not.toBeInTheDocument();
  });

  it('keeps a dismissed warning quiet while the same failure stands', () => {
    const view = renderWithNotices(notices(idle, actionError));
    dismiss();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(notices(idle, actionError));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the failure again once it recovered and recurs', () => {
    const view = renderWithNotices(notices(idle, actionError));
    dismiss();
    view.rerender(notices(idle, null));
    view.rerender(notices(idle, actionError));
    expect(screen.getByRole('alert')).toHaveTextContent(importFailed);
  });

  it('shows a new failure without the one dismissed before it', () => {
    const view = renderWithNotices(notices(unavailable, null));
    dismiss();
    view.rerender(notices(unavailable, actionError));
    expect(toast()).toHaveTextContent(importFailed);
    expect(toast()).not.toHaveTextContent(REGISTRY_REASON);
  });

  it('keeps a dismissed failure quiet while the other recovers, and shows the one that recurs alone', () => {
    const view = renderWithNotices(notices(unavailable, null));
    dismiss();
    view.rerender(notices(unavailable, actionError));
    dismiss();
    view.rerender(notices(available, actionError));
    expect(toast()).not.toBeInTheDocument();
    view.rerender(notices(unavailable, actionError));
    expect(toast()).toHaveTextContent(REGISTRY_REASON);
    expect(toast()).not.toHaveTextContent(importFailed);
  });

  it('presents failures in the active locale', () => {
    const message: WorkshopPreviewUiMessage = {
      kind: 'input',
      reason: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
      resourceViolation: { resource: 'local-entries', limit: 4_096, actual: 4_097, stage: 'json-structure' },
    };
    renderWithNotices(<LocaleProvider>
      {notices(idle, { code: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', category: 'input', retryable: false, stage: 'json-structure', message })}
    </LocaleProvider>);
    const expectLocale = (locale: Locale) => {
      act(() => setClientLocale(locale));
      expect(screen.getByRole('alert')).toHaveTextContent(presentTestPreviewMessage(message, locale));
    };
    try {
      expectLocale('en');
      expectLocale('zh');
    } finally {
      act(() => setClientLocale('en'));
    }
  });
});
