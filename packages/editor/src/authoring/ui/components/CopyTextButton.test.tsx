// @vitest-environment jsdom

import { translate } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { installEffectTestClock } from '../__fixtures__/effect-test-runner';
import { messages } from '../messages';
import { CopyTextButton } from './CopyTextButton';

const copiedLabel = translate(messages, 'en', 'copytextbutton.copied');
const label = 'Copy package ID';

describe('CopyTextButton', () => {
  const clock = installEffectTestClock();
  let copied: string[];

  beforeEach(() => {
    copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { copied.push(text); } },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  /** Clicks the button and lets the clipboard answer. */
  async function click(name: string) {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
    });
  }

  function renderButton() {
    render(<clock.Provider><CopyTextButton label={label} value="mod:snow" /></clock.Provider>);
  }

  it('confirms the copy for 1.6 seconds', async () => {
    renderButton();
    await click(label);

    await clock.advance(1_599);
    const confirmedUntilDue = screen.queryByRole('button', { name: copiedLabel }) !== null;
    await clock.advance(1);

    expect({ copied, confirmedUntilDue }).toEqual({ copied: ['mod:snow'], confirmedUntilDue: true });
    expect(screen.getByRole('button', { name: label })).toBeVisible();
  });

  it('restarts the confirmation when the value is copied again', async () => {
    renderButton();
    await click(label);
    await clock.advance(1_000);
    await click(copiedLabel);

    await clock.advance(1_000);

    expect(copied).toEqual(['mod:snow', 'mod:snow']);
    expect(screen.getByRole('button', { name: copiedLabel })).toBeVisible();
  });
});
