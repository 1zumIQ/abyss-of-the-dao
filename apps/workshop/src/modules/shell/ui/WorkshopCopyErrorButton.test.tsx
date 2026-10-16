// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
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
    expect(screen.queryByText(failureId)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
    expect(copied).toContain(failureId);
    expect(copied).toContain('DIRECTORY_UNAVAILABLE');

    view.rerender(<WorkshopCopyErrorButton failure={{ failureId: nextFailureId }} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
    await screen.findByRole('button', { name: 'Copied' });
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
    expect(screen.queryByText('Private clipboard failure')).not.toBeInTheDocument();
    fireEvent.click(retry);

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeEnabled();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining(failureId));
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
