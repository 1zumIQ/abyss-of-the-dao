/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

import { HelpHint } from './help-hint';
import { uiMessages } from './ui-messages';

const triggerName = translate(uiMessages, 'en', 'viewHelpFor', { label: 'Version' });

const HELP_TEXT = 'Use a three-part version number without a prefix.';

function renderHelpHint() {
  render(
    <>
      <HelpHint label="Version">{HELP_TEXT}</HelpHint>
      <button type="button">Outside action</button>
    </>,
  );
  return screen.getByRole('button', { name: triggerName });
}

function touchTap(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'touch' });
  fireEvent.pointerUp(trigger, { button: 0, pointerType: 'touch' });
  fireEvent.click(trigger);
}

describe('HelpHint', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('shows a supplied icon instead of the question mark, under the same accessible name', () => {
    render(<HelpHint icon={<svg role="img" aria-label="Info" />} label="Version">{HELP_TEXT}</HelpHint>);
    const trigger = screen.getByRole('button', { name: triggerName });
    expect(within(trigger).getByRole('img', { name: 'Info', hidden: true })).toBeInTheDocument();
    expect(trigger).not.toHaveTextContent('?');
  });

  it('opens on hover and describes the trigger with the complete help', async () => {
    const trigger = renderHelpHint();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.pointerMove(trigger, { pointerType: 'mouse' });

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent(HELP_TEXT);
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);
  });

  it('opens on keyboard focus and supports Escape dismissal', async () => {
    const trigger = renderHelpHint();

    act(() => {
      trigger.focus();
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(HELP_TEXT);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('supports touch taps and outside dismissal', async () => {
    const trigger = renderHelpHint();

    touchTap(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(HELP_TEXT);

    touchTap(trigger);
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    touchTap(trigger);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    touchTap(screen.getByRole('button', { name: 'Outside action' }));
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });
});
