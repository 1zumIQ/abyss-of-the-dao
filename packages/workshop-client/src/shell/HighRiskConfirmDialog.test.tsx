/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  HighRiskConfirmDialog,
  type HighRiskConfirmationPolicy,
} from './HighRiskConfirmDialog';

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
    // English sentences are separated; Chinese ones run together.
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining('. Consequence:'));
  });

  it('requires the explicit confirmation action and reports cancellation separately', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('runs the operation only from the confirmation button', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: "Confirm ban" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
