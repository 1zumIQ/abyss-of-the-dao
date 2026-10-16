/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
const cardInvalid = { kind: 'text', key: 'cardInvalid' } as const;

describe('Workshop preview failure feedback', () => {
  it('keeps both asynchronous failures discoverable and clears the warning on recovery', async () => {
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices
      registry={{ status: 'unavailable', source: null, error: {
        code: 'registry-unavailable', category: 'registry', message: { kind: 'registry', reason: 'INDEX_SOURCE_UNAVAILABLE' },
        retryable: true, stage: null, failureId,
      } }}
      actionError={{ code: 'card-invalid', category: 'input', message: cardInvalid, retryable: false, stage: null }}
    />);
    expect(screen.getByRole('alert')).toHaveTextContent("Preview directory temporarily unavailable");
    expect(screen.getByText(/Directory connection failed.*Import failed/)).toBeInTheDocument();
    for (const disclosure of screen.getAllByText("Diagnostics")) fireEvent.click(disclosure);
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
    await act(async () => {
      view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Directory connection failed/)).not.toBeInTheDocument();
  });
  it('dismisses the current warning and shows later failures, including after recovery', () => {
    const error = { code: 'card-invalid' as const, category: 'input' as const,
      message: cardInvalid, retryable: false, stage: null };
    const registry = { status: 'idle' as const, source: null, error: null };
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('region', { name: "Page notifications" })).toContainElement(screen.getByRole('alert'));
    fireEvent.click(screen.getByRole('button', { name: "Dismiss preview notice" }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={registry} />);
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Import failed');
  });

  it('presents failures in the active locale', () => {
    renderWithNotices(<LocaleProvider>
      <WorkshopPreviewFailureNotices
        registry={{ status: 'idle', source: null, error: null }}
        actionError={{ code: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', category: 'input', retryable: false, stage: 'json-structure',
          message: { kind: 'input', reason: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', resourceViolation: {
            resource: 'local-entries', limit: 4_096, actual: 4_097, stage: 'json-structure',
          } } }}
      />
    </LocaleProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('Limit: Total worldbook and regex entries 4,096; detected 4,097.');
    act(() => setClientLocale('zh'));
    try {
      expect(screen.getByRole('alert')).toHaveTextContent('世界书和正则条目过多');
      expect(screen.getByRole('alert')).toHaveTextContent('上限：世界书与正则条目总数 4,096；本次检测到 4,097。');
    } finally {
      act(() => setClientLocale('en'));
    }
  });
});
