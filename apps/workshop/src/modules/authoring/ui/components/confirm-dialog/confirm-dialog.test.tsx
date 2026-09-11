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
      title="版本冲突"
      description="这份草稿已在其他地方被修改。"
      confirmLabel="重新载入"
      destructive
      onConfirm={onConfirm}
    />
  );
}

describe('ConfirmDialog', () => {
  it('renders title, description, and fires onConfirm from the confirm button', () => {
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);

    expect(screen.getByText('版本冲突')).toBeInTheDocument();
    expect(screen.getByText('这份草稿已在其他地方被修改。')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      '这份草稿已在其他地方被修改。',
    );

    fireEvent.click(screen.getByRole('button', { name: '重新载入' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('reports cancellation through onOpenChange without confirming', () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="删除条目？"
        description="删除后无法恢复。"
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps both actions disabled while busy', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="处理中"
        description="操作完成前请稍候。"
        busy
        onConfirm={() => undefined}
      />,
    );

    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '确认' })).toBeDisabled();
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
        label="文件路径"
        initialValue="assets/"
        onConfirm={onConfirm}
      />,
    );

    const input = screen.getByRole('textbox', { name: '文件路径' });
    fireEvent.change(input, { target: { value: 'assets/theme.css' } });
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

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
        label="文件路径"
        validate={(value) => (value.endsWith('.css') ? null : '路径需要以 .css 结尾。')}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: '文件路径' }), {
      target: { value: 'assets/theme' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    expect(screen.getByRole('alert')).toHaveTextContent('路径需要以 .css 结尾。');
    expect(onConfirm).not.toHaveBeenCalled();
    const input = screen.getByRole('textbox', { name: '文件路径' });
    expect(input).toHaveAccessibleDescription('路径需要以 .css 结尾。');
    fireEvent.click(screen.getByRole('button', { name: '查看文件路径错误' }));
    expect(screen.getByRole('dialog', { name: '文件路径错误' })).toHaveTextContent('路径需要以 .css 结尾。');
    fireEvent.change(input, { target: { value: 'assets/theme.css' } });
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('button', { name: '查看文件路径错误' })).not.toBeInTheDocument();
  });
});
