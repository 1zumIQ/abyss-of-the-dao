/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  HighRiskConfirmDialog,
  type HighRiskConfirmationPolicy,
} from './HighRiskConfirmDialog';
import { messages } from './messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

const policy = {
  title: 'Ban publisher?',
  confirmLabel: 'Confirm ban',
  targetLabel: '@snow（pub_v1_snow）',
  consequence: 'This account will no longer be able to perform Workshop writes',
  irreversibility: 'This security action record will be retained permanently',
  selfActionWarning: 'This is your current account; confirmation will remove write access from this session',
} satisfies HighRiskConfirmationPolicy;

function Harness({ onConfirm }: Readonly<{ onConfirm: () => void }>) {
  const [open, setOpen] = useState(true);
  return (
    <HighRiskConfirmDialog
      onConfirm={onConfirm}
      onOpenChange={setOpen}
      open={open}
      policy={policy}
    />
  );
}

describe('HighRiskConfirmDialog', () => {
  afterEach(async () => {
    await act(async () => { setClientLocale('en'); });
  });

  it('presents the target, consequence, irreversibility, and self-action warning', () => {
    render(<Harness onConfirm={() => undefined} />);

    const dialog = screen.getByRole('dialog');
    for (const detail of [
      policy.targetLabel,
      policy.consequence,
      policy.irreversibility,
      policy.selfActionWarning,
    ]) {
      expect(dialog).toHaveAccessibleDescription(expect.stringContaining(detail));
    }
  });

  // Wording is the behaviour: English sentences are separated; Chinese ones run together.
  it.each([
    ['en', ' '],
    ['zh', ''],
  ] as const)('joins the description sentences for %s', async (locale, separator) => {
    render(<LocaleProvider><Harness onConfirm={() => undefined} /></LocaleProvider>);

    await act(async () => { setClientLocale(locale); });

    const target = translate(messages, locale, 'highriskconfirmationdescription.target', { value1: policy.targetLabel });
    const consequence = translate(messages, locale, 'highriskconfirmationdescription.consequence', { value1: policy.consequence });
    expect(screen.getByRole('dialog'))
      .toHaveAccessibleDescription(expect.stringContaining(`${target}${separator}${consequence}`));
  });

  it('closes on cancel without running the operation', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: t('confirmdialog.cancel') }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('runs the operation from the confirmation button', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: policy.confirmLabel }));

    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
