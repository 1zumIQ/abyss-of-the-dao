// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopCopyErrorButton } from './WorkshopCopyErrorButton';

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
const nextFailureId = '725f2d27-bf41-4b29-9e11-dc02b01b9794';

describe('Workshop copy error button', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('copies the current failure privately and clears feedback when it changes', async () => {
    let copied = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: async (value: string) => { copied = value; } } });
    const view = render(<WorkshopCopyErrorButton failure={{ failureId, code: 'DIRECTORY_UNAVAILABLE' }} />);

    expect(screen.queryByText(/Diagnostics|Diagnostic ID|DIRECTORY_UNAVAILABLE/u)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(failureId);
    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));

    expect(await screen.findByRole('button', { name: /copied.*copy error/iu })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
    expect(copied).toContain(failureId);
    expect(copied).toContain('DIRECTORY_UNAVAILABLE');

    view.rerender(<WorkshopCopyErrorButton failure={{ failureId: nextFailureId }} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
    await screen.findByRole('button', { name: /^Copied/u });
    expect(copied).toContain(nextFailureId);
    expect(copied).not.toContain(failureId);
  });

  it('shows clipboard failure feedback and lets the same control retry', async () => {
    const writeText = vi.fn()
      .mockRejectedValueOnce(new Error('Private clipboard failure'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<WorkshopCopyErrorButton failure={{ failureId, code: 'DIRECTORY_UNAVAILABLE' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
    const retry = await screen.findByRole('button', { name: 'Copy failed. Try again.' });
    expect(screen.getByRole('status')).toHaveTextContent('Copy failed. Try again.');
    expect(document.body).not.toHaveTextContent('Private clipboard failure');
    fireEvent.click(retry);

    expect(await screen.findByRole('button', { name: /^Copied/u })).toBeEnabled();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining(failureId));
  });

  it('does not announce an outdated report when a pending copy finishes', async () => {
    let finishCopy!: () => void;
    const pendingCopy = new Promise<void>((resolve) => { finishCopy = resolve; });
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pendingCopy } });
    const view = render(<WorkshopCopyErrorButton failure={{ failureId }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
    view.rerender(<WorkshopCopyErrorButton failure={{ failureId: nextFailureId }} />);
    await act(async () => { finishCopy(); });

    expect(screen.getByRole('button', { name: 'Copy error' })).toBeEnabled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('omits the control when the report contains no safe details', () => {
    render(<WorkshopCopyErrorButton failure={{
      failureId: 'private-token',
      code: 'https://private.example/token',
      reason: 'Cookie: private',
    }} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
