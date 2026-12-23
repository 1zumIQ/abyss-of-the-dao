/** @vitest-environment jsdom */

import '@testing-library/jest-dom/vitest';
import { translate } from '@daoyuan/i18n/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { CodeBlockCopyButton } from './code-block';
import { uiMessages } from './ui-messages';

const COPY = translate(uiMessages, 'en', 'copy');
const COPIED = translate(uiMessages, 'en', 'copied');
const COPY_FAILED = translate(uiMessages, 'en', 'copyFailed');

describe('CodeBlockCopyButton', () => {
  const clock = installEffectTestClock();
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(document, 'execCommand');
  });

  async function click(name: string) {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
  }

  it('restarts its two-second confirmation when the code is copied again', async () => {
    render(<clock.Provider><CodeBlockCopyButton value="const a = 1;" /></clock.Provider>);
    await click(COPY);
    await clock.advance(1_500);
    await click(COPIED);

    await clock.advance(1_999);
    expect(screen.getByRole('button', { name: COPIED })).toBeInTheDocument();
    await clock.advance(1);

    expect(screen.getByRole('button', { name: COPY })).toBeInTheDocument();
  });

  it('copies through the legacy command when the browser denies the Clipboard API', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const copied: string[] = [];
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => {
      copied.push((document.activeElement as HTMLTextAreaElement).value);
      return true;
    } });
    render(<clock.Provider><CodeBlockCopyButton value="const a = 1;" /></clock.Provider>);

    await click(COPY);

    expect(copied).toEqual(['const a = 1;']);
    expect(screen.getByRole('button', { name: COPIED })).toBeInTheDocument();
  });

  it('shows that every copy method failed, then offers the copy again', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<clock.Provider><CodeBlockCopyButton value="const a = 1;" /></clock.Provider>);

    await click(COPY);

    expect(screen.getByText(COPY_FAILED)).toBeVisible();
    expect(screen.getByRole('button', { name: COPY_FAILED })).toBeEnabled();
    await clock.advance(6_000);
    expect(screen.getByRole('button', { name: COPY })).toBeInTheDocument();
  });
});
