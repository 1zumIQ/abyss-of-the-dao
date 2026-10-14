/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

describe('Workshop preview failure feedback', () => {
  it('keeps both asynchronous failures discoverable and clears the warning on recovery', async () => {
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices
      registry={{ status: 'unavailable', source: null, error: {
        code: 'registry-unavailable', category: 'registry', message: '无法读取公开目录', retryable: true, stage: null, failureId,
      } }}
      actionError={{ code: 'card-invalid', category: 'input', message: 'Character file invalid，请重新选择', retryable: false, stage: null }}
    />);
    expect(screen.getByRole('alert')).toHaveTextContent("Preview directory temporarily unavailable");
    expect(screen.getByText(/无法读取公开目录；Character file invalid/)).toBeInTheDocument();
    for (const disclosure of screen.getAllByText("Diagnostics")) fireEvent.click(disclosure);
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
    await act(async () => {
      view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/无法读取公开目录/)).not.toBeInTheDocument();
  });
  it('dismisses the current warning and shows later failures, including after recovery', () => {
    const error = { code: 'card-invalid' as const, category: 'input' as const,
      message: 'Character file invalid', retryable: false, stage: null };
    const registry = { status: 'idle' as const, source: null, error: null };
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('region', { name: "Page notifications" })).toContainElement(screen.getByRole('alert'));
    fireEvent.click(screen.getByRole('button', { name: "Dismiss preview notice" }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={registry} />);
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Character file invalid');
  });

});
