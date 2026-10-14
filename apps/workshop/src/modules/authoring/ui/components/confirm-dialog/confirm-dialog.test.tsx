/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './ConfirmDialog';
import { PromptDialog } from './PromptDialog';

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
  it('renders title, description, and fires onConfirm from the confirm button', () => {
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);

    expect(screen.getByText("Version conflict")).toBeInTheDocument();
    expect(screen.getByText('这份草稿已在其他地方被修改。')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      '这份草稿已在其他地方被修改。',
    );

    fireEvent.click(screen.getByRole('button', { name: "Reload" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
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

    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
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

    expect(screen.getByRole('button', { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Confirm" })).toBeDisabled();
  });
});

describe('PromptDialog', () => {
  it('passes the input value to onConfirm', () => {
    const onConfirm = vi.fn();
    render(
      <PromptDialog
        open
        onOpenChange={() => undefined}
        title="新建样式文件"
        description="输入草稿内的新样式文件路径。"
        label="File path"
        initialValue="assets/"
        onConfirm={onConfirm}
      />,
    );

    const input = screen.getByRole('textbox', { name: "File path" });
    fireEvent.change(input, { target: { value: 'assets/theme.css' } });
    fireEvent.click(screen.getByRole('button', { name: "Confirm" }));

    expect(onConfirm).toHaveBeenCalledWith('assets/theme.css');
  });

  it('exposes associated validation details and blocks confirmation', () => {
    const onConfirm = vi.fn();
    render(
      <PromptDialog
        open
        onOpenChange={() => undefined}
        title="新建样式文件"
        description="输入草稿内的新样式文件路径。"
        label="File path"
        validate={(value) => (value.endsWith('.css') ? null : '路径需要以 .css 结尾。')}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: "File path" }), {
      target: { value: 'assets/theme' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Confirm" }));

    expect(screen.getByRole('alert')).toHaveTextContent('路径需要以 .css 结尾。');
    expect(onConfirm).not.toHaveBeenCalled();
    const input = screen.getByRole('textbox', { name: "File path" });
    expect(input).toHaveAccessibleDescription('路径需要以 .css 结尾。');
    fireEvent.click(screen.getByRole('button', { name: "View File path error" }));
    expect(screen.getByRole('dialog', { name: "File path error" })).toHaveTextContent('路径需要以 .css 结尾。');
    fireEvent.change(input, { target: { value: 'assets/theme.css' } });
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('button', { name: "View File path error" })).not.toBeInTheDocument();
  });
});
