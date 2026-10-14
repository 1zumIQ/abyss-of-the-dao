/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  HighRiskConfirmDialog,
  highRiskConfirmationDescription,
  type HighRiskConfirmationPolicy,
} from './HighRiskConfirmDialog';

const policy: HighRiskConfirmationPolicy = {
  title: 'Ban publisher?',
  confirmLabel: 'Confirm ban',
  targetLabel: '@snow（pub_v1_snow）',
  consequence: 'This account will no longer be able to perform Workshop writes',
  irreversibility: 'This security action record will be retained permanently',
  selfActionWarning: 'This is your current account; confirmation will remove write access from this session',
};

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

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      highRiskConfirmationDescription(policy),
    );
    expect(screen.getByText(/Target: @snow/)).toHaveTextContent(
      'Consequence: This account will no longer be able to perform Workshop writes',
    );
    expect(screen.getByText(/Target: @snow/)).toHaveTextContent(
      'Irreversible: This security action record will be retained permanently',
    );
    expect(screen.getByText(/Target: @snow/)).toHaveTextContent(
      'Self-action warning: This is your current account',
    );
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
