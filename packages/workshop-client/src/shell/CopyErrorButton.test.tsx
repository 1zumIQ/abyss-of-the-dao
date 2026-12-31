// @vitest-environment jsdom
import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { translate } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CopyErrorButton } from './CopyErrorButton';

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
const nextFailureId = '725f2d27-bf41-4b29-9e11-dc02b01b9794';

const copyErrorCopy = {
  copy: diagnosticsMessages.en.copyDiagnostics,
  copied: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }),
} as const;

describe('Workshop copy error button', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function stubClipboard() {
    const clipboard = { text: '' };
    vi.stubGlobal('navigator', { clipboard: { writeText: async (value: string) => { clipboard.text = value; } } });
    return clipboard;
  }

  it('keeps the failure details off the page', () => {
    render(<CopyErrorButton failure={{ failureId, code: 'DIRECTORY_UNAVAILABLE' }} />);

    expect(document.body).not.toHaveTextContent(failureId);
    expect(document.body).not.toHaveTextContent('DIRECTORY_UNAVAILABLE');
  });

  it('copies the current failure and confirms it', async () => {
    const clipboard = stubClipboard();
    render(<CopyErrorButton failure={{ failureId, code: 'DIRECTORY_UNAVAILABLE' }} />);

    fireEvent.click(screen.getByRole('button', { name: copyErrorCopy.copy }));

    expect(await screen.findByRole('button', { name: copyErrorCopy.copied })).toBeEnabled();
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
    expect(clipboard.text).toContain(failureId);
    expect(clipboard.text).toContain('DIRECTORY_UNAVAILABLE');
  });

  it('clears the feedback and copies only the new failure after it changes', async () => {
    const clipboard = stubClipboard();
    const view = render(<CopyErrorButton failure={{ failureId, code: 'DIRECTORY_UNAVAILABLE' }} />);
    fireEvent.click(screen.getByRole('button', { name: copyErrorCopy.copy }));
    await screen.findByRole('button', { name: copyErrorCopy.copied });

    view.rerender(<CopyErrorButton failure={{ failureId: nextFailureId }} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: copyErrorCopy.copy }));
    await screen.findByRole('button', { name: copyErrorCopy.copied });

    expect(clipboard.text).toContain(nextFailureId);
    expect(clipboard.text).not.toContain(failureId);
  });

  it('omits the control when the report contains no safe details', () => {
    render(<CopyErrorButton failure={{
      failureId: 'private-token',
      code: 'https://private.example/token',
      reason: 'Cookie: private',
    }} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
