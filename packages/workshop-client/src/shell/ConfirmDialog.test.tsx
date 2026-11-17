/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

import { ConfirmDialog } from './ConfirmDialog';
import { messages } from './messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

function ConfirmHarness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Version conflict"
      description="这份草稿已在其他地方被修改。"
      confirmLabel="Reload"
      destructive
      onConfirm={onConfirm}
    />
  );
}

describe('ConfirmDialog', () => {
  it('names and describes the dialog from its title and description', () => {
    render(<ConfirmHarness onConfirm={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Version conflict' })).toHaveAccessibleDescription(
      '这份草稿已在其他地方被修改。',
    );
  });

  it('confirms from the labelled confirm button', () => {
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('reports cancellation through onOpenChange without confirming', () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete entry?"
        description="Deletion cannot be undone."
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: t('confirmdialog.cancel') }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps both actions disabled while busy', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Processing"
        description="操作完成前请稍候。"
        busy
        onConfirm={() => undefined}
      />,
    );

    expect(screen.getByRole('button', { name: t('confirmdialog.cancel') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('confirmdialog.confirm') })).toBeDisabled();
  });
});
