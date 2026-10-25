/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PromptDialog } from './PromptDialog';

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
