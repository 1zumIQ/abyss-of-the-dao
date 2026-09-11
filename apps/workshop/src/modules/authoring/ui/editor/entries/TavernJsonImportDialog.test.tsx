/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TavernJsonImportDialog } from './TavernJsonImportDialog';

const existingEntries = [
  { type: 'worldbook' as const, localId: 0 },
  {
    type: 'regex' as const,
    localId: '123e4567-e89b-42d3-a456-426614174000',
  },
];

function renderDialog(overrides: Partial<{
  importing: boolean;
  open: boolean;
}> = {}) {
  const onImport = vi.fn(async () => undefined);
  const onOpenChange = vi.fn();
  render(
    <TavernJsonImportDialog
      existingEntries={existingEntries}
      importing={overrides.importing ?? false}
      open={overrides.open ?? true}
      onImport={onImport}
      onOpenChange={onOpenChange}
    />,
  );
  return { onImport, onOpenChange };
}

describe('TavernJsonImportDialog', () => {
  it('associates unreadable file feedback and recovers when valid JSON is pasted', async () => {
    const user = userEvent.setup();
    renderDialog();
    const file = new File(['invalid bytes'], 'invalid.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => { throw new Error('read failed'); } });
    const input = screen.getByLabelText('选择 Tavern JSON 文件');
    await user.upload(input, file);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('无法按 UTF-8 读取所选 JSON 文件。');
    await user.click(screen.getByRole('button', { name: '查看Tavern JSON 文件错误' }));
    expect(screen.getByRole('dialog', { name: 'Tavern JSON 文件错误' })).toHaveTextContent('UTF-8');
    await user.keyboard('{Escape}');
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), { target: { value: '{}' } });
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: '预览转换结果' })).toBeEnabled();
  });

  it('uses a selected JSON file in the shared preview and appends only after confirmation', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    const source = JSON.stringify({
      entries: {
        7: {
          uid: 7,
          comment: 'North',
          content: 'Snow lore',
          extra: { provider: 'third-party' },
        },
      },
    });
    const file = new File([source], 'north.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode(source).buffer,
    });

    await user.upload(screen.getByLabelText('选择 Tavern JSON 文件'), file);

    expect(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' })).toHaveValue(source);
    expect((screen.getByLabelText('选择 Tavern JSON 文件') as HTMLInputElement).files?.[0]).toBe(file);
    await user.click(screen.getByRole('button', { name: '预览转换结果' }));

    expect(screen.getByText('完整世界书')).toBeInTheDocument();
    expect(screen.getByText((_content, element) => (
      element?.tagName === 'DD'
      && element.textContent === '世界书 1 个 · Regex 0 个'
    ))).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('/entries/7/extra');
    expect(onImport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '追加 1 个条目' }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'append',
      entries: [expect.objectContaining({ type: 'worldbook', sourceId: 7 })],
    })));
  });

  it('keeps newer pasted content when an earlier file read finishes late', async () => {
    const user = userEvent.setup();
    renderDialog();
    let finishFileRead: ((value: ArrayBuffer) => void) | undefined;
    const staleSource = JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174001',
      scriptName: 'Stale file',
      findRegex: 'stale',
      placement: [2],
    });
    const pastedSource = JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174002',
      scriptName: 'Pasted value',
      findRegex: 'current',
      placement: [2],
    });
    const file = new File([staleSource], 'stale.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => new Promise<ArrayBuffer>((resolve) => {
        finishFileRead = resolve;
      }),
    });

    await user.upload(screen.getByLabelText('选择 Tavern JSON 文件'), file);
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: { value: pastedSource },
    });
    finishFileRead?.(new TextEncoder().encode(staleSource).buffer);

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' })).toHaveValue(pastedSource);
    });
    expect(screen.queryByText('stale.json')).not.toBeInTheDocument();
  });

  it('shows a located JSON error and allows cancellation without a write', async () => {
    const user = userEvent.setup();
    const { onImport, onOpenChange } = renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: { value: '{\n  "entries": {' },
    });

    await user.click(screen.getByRole('button', { name: '预览转换结果' }));

    expect(screen.getByRole('alert')).toHaveTextContent('第 2 行');
    expect(screen.queryByRole('button', { name: /追加 \d+ 个条目/u })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取消导入' }));
    expect(onImport).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows a bounded summary when the source contains many conversion warnings', async () => {
    const user = userEvent.setup();
    renderDialog();
    const unknownFields = Object.fromEntries(Array.from(
      { length: 125 },
      (_, index) => [`unknown${index}`, true],
    ));
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: {
        value: JSON.stringify({
          scriptName: 'Many fields',
          findRegex: 'snow',
          placement: [2],
          ...unknownFields,
        }),
      },
    });

    await user.click(screen.getByRole('button', { name: '预览转换结果' }));

    const warningSummary = screen.getByRole('status', { name: '需要检查的转换' });
    expect(warningSummary).toHaveTextContent('另有');
    expect(within(warningSummary).getAllByRole('listitem').length).toBeLessThanOrEqual(101);
  });

  it('requires a second destructive confirmation before replacing existing entries', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: {
        value: JSON.stringify({
          id: '123e4567-e89b-42d3-a456-426614174001',
          scriptName: 'Cleanup',
          findRegex: 'snow',
          placement: [2],
        }),
      },
    });
    await user.selectOptions(screen.getByRole('combobox', { name: '导入模式' }), 'replace');
    await user.click(screen.getByRole('button', { name: '预览转换结果' }));
    await user.click(screen.getByRole('button', { name: '继续覆盖' }));

    let confirmation = screen.getByRole('dialog', { name: '覆盖现有条目？' });
    expect(confirmation).toHaveTextContent('移除 2 个现有条目');
    await user.click(within(confirmation).getByRole('button', { name: '取消' }));
    expect(onImport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '继续覆盖' }));
    confirmation = screen.getByRole('dialog', { name: '覆盖现有条目？' });
    await user.click(within(confirmation).getByRole('button', { name: '确认覆盖' }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'replace',
      entries: [expect.objectContaining({ type: 'regex' })],
    })));
  });
});
