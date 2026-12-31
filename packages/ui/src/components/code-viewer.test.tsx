/** @vitest-environment jsdom */

import '@testing-library/jest-dom/vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CodeViewer } from './code-viewer';
import { uiMessages } from './ui-messages';

const t = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => translate(uiMessages, 'en', key, parameters);
const LONG = `first line\n${'x'.repeat(40 * 1024)}\n${'y'.repeat(40 * 1024)}\nlast line`;

describe('CodeViewer', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    Element.prototype.scrollIntoView = () => undefined;
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('shows long code page by page', () => {
    render(<CodeViewer name="Code" source={LONG} />);
    expect(screen.getByText('first line')).toBeVisible();
    expect(screen.queryByText('last line')).toBeNull();
    expect(screen.getByRole('button', { name: t('previousPart') })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: t('nextPart') }));

    expect(screen.getByText('last line')).toBeVisible();
    expect(screen.getByRole('button', { name: t('nextPart') })).toBeDisabled();
  });

  it('copies all of the code from any page', async () => {
    render(<CodeViewer name="Code" source={LONG} />);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('copy') })); });

    expect(writeText).toHaveBeenCalledWith(LONG);
    expect(screen.getByRole('button', { name: t('copied') })).toBeVisible();
  });

  it('copies the original when it shows another form of the code', async () => {
    render(<CodeViewer copySource="<b>a</b>" name="Replace" source={'<b>\n  a\n</b>'} />);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('copy') })); });

    expect(writeText).toHaveBeenCalledWith('<b>a</b>');
  });

  it('keeps a mark whole where the colours cut through it', async () => {
    const source = '<b>$<realm></b>';
    render(<CodeViewer
      language="html"
      markLine={() => [{ text: '<b>', mark: false }, { text: '$<realm>', mark: true }, { text: '</b>', mark: false }]}
      name="Replace"
      source={source}
    />);
    const code = screen.getByRole('code');
    // A colour splits the text before the mark into its own element.
    await waitFor(() => expect(screen.getAllByText('b')[0]).toBeVisible(), { timeout: 5_000 });

    expect(screen.getByText('$<realm>')).toHaveRole('mark');
    expect(code).toHaveTextContent(source);
  });

  it('turns line wrapping off and on', () => {
    render(<CodeViewer name="Code" source="a" />);
    const wrap = screen.getByRole('button', { name: t('wrapLines') });
    expect(wrap).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(wrap);

    expect(wrap).toHaveAttribute('aria-pressed', 'false');
  });
});
