/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { ToastProvider } from '@daoyuan/ui/toast';

import { presentTestPreviewMessage } from '../../../testing/registry-presentation';
import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
const actionFailureId = '725f2d27-bf41-4b29-9e11-dc02b01b9794';
const cardInvalid = { kind: 'text', key: 'cardInvalid' } as const;

afterEach(() => vi.unstubAllGlobals());

describe('Workshop preview failure feedback', () => {
  it('keeps both asynchronous failures discoverable and clears the warning on recovery', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const view = renderWithNotices(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage}
      registry={{ status: 'unavailable', source: null, error: {
        code: 'registry-unavailable', category: 'registry', message: { kind: 'registry', reason: 'INDEX_SOURCE_UNAVAILABLE' },
        retryable: true, stage: null, failureId,
      } }}
      actionError={{ code: 'card-invalid', category: 'input', message: cardInvalid, retryable: false, stage: null, failureId: actionFailureId }}
    />);
    expect(screen.getByRole('alert')).toHaveTextContent(/INDEX_SOURCE_UNAVAILABLE.*Import failed/);
    const toast = screen.getByRole('alertdialog', { hidden: true });
    await act(async () => {
      fireEvent.click(within(toast).getByRole('button', { name: "Copy error", hidden: true }));
    });
    const copied = writeText.mock.calls[0]?.[0];
    expect(copied).toContain(failureId);
    expect(copied).toContain('registry-unavailable');
    expect(copied).toContain(actionFailureId);
    expect(copied).toContain('card-invalid');
    view.rerender(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
  });
  it('dismisses the current warning and shows later failures, including after recovery', () => {
    const error = { code: 'card-invalid' as const, category: 'input' as const,
      message: cardInvalid, retryable: false, stage: null };
    const registry = { status: 'idle' as const, source: null, error: null };
    const view = renderWithNotices(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={error} registry={registry} />);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={error} registry={registry} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={null} registry={registry} />);
    view.rerender(<WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} actionError={error} registry={registry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Import failed');
  });

  it('presents failures in the active locale', () => {
    renderWithNotices(<LocaleProvider>
      <WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage}
        registry={{ status: 'idle', source: null, error: null }}
        actionError={{ code: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', category: 'input', retryable: false, stage: 'json-structure',
          message: { kind: 'input', reason: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', resourceViolation: {
            resource: 'local-entries', limit: 4_096, actual: 4_097, stage: 'json-structure',
          } } }}
      />
    </LocaleProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent(/too many worldbook and regex entries/i);
    act(() => setClientLocale('zh'));
    try {
      expect(screen.getByRole('alert')).toHaveTextContent('世界书和正则条目过多');
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('keeps each dismissed failure quiet while the other failure changes or recovers', () => {
    const registryError = { code: 'registry-unavailable' as const, category: 'registry' as const,
      message: { kind: 'registry', reason: 'INDEX_SOURCE_UNAVAILABLE' } as const,
      retryable: true, stage: null };
    const actionError = { code: 'card-invalid' as const, category: 'input' as const,
      message: cardInvalid, retryable: false, stage: null };
    const unavailable = { status: 'unavailable' as const, source: null, error: registryError };
    const available = { status: 'available' as const, source: 'current' as const, error: null };
    const notices = (registry: typeof unavailable | typeof available, action: typeof actionError | null) => (
      <WorkshopPreviewFailureNotices presentMessage={presentTestPreviewMessage} registry={registry} actionError={action} />
    );
    const view = renderWithNotices(notices(unavailable, null));
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText('Close'));
    view.rerender(notices(unavailable, actionError));
    const toast = screen.getByRole('alertdialog', { hidden: true });
    expect(toast).toHaveTextContent('Import failed');
    expect(toast).not.toHaveTextContent('INDEX_SOURCE_UNAVAILABLE');
    fireEvent.click(within(toast).getByLabelText('Close'));
    view.rerender(notices(available, actionError));
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    view.rerender(notices(unavailable, actionError));
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent('INDEX_SOURCE_UNAVAILABLE');
    expect(screen.getByRole('alertdialog', { hidden: true })).not.toHaveTextContent('Import failed');
  });
});
