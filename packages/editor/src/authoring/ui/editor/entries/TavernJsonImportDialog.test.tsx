/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { TavernJsonImportDialog, type TavernJsonImportDialogProps } from './TavernJsonImportDialog';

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
  onImport: TavernJsonImportDialogProps['onImport'];
}> = {}) {
  const onImport = vi.fn(overrides.onImport ?? (async () => []));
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
  it('localizes imported script diagnostics and changes retained warnings with the locale', async () => {
    const { unmount } = render(<LocaleProvider initialLocale="en"><TavernJsonImportDialog
      existingEntries={[]} importing={false} open scriptEditingEnabled onImport={vi.fn(async () => [])} onOpenChange={vi.fn()}
    /></LocaleProvider>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Paste Tavern JSON' }), { target: { value: JSON.stringify({
      type: 'script', enabled: true, name: '作者脚本', content: "import('https://example.test/repo@main/panel.js')",
      info: '', button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
    }) } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview conversion results' }));
    expect(await screen.findByText(/Line 1, column 1:.*not frozen.*@main/u)).toBeInTheDocument();
    expect(screen.queryByText(/Dynamic import\(\) loads another module/u)).not.toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(/第 1 行第 1 列.*不随本次提交冻结.*@main/u)).toBeInTheDocument();
    expect(screen.queryByText(/not frozen with this submission/u)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '追加 1 个条目' })).toBeEnabled();
    unmount();
    setClientLocale('en');
  });

  it('associates unreadable file feedback and recovers when valid JSON is pasted', async () => {
    const user = userEvent.setup();
    renderDialog();
    const file = new File(['invalid bytes'], 'invalid.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => { throw new Error('read failed'); } });
    const input = screen.getByLabelText("Select Tavern JSON file");
    await user.upload(input, file);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription();
    await user.click(screen.getByRole('button', { name: "View Tavern JSON file error" }));
    expect(screen.getByRole('dialog', { name: "Tavern JSON file error" })).toHaveTextContent('UTF-8');
    await user.keyboard('{Escape}');
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), { target: { value: '{}' } });
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: "Preview conversion results" })).toBeEnabled();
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

    await user.upload(screen.getByLabelText("Select Tavern JSON file"), file);

    expect(screen.getByRole('textbox', { name: "Paste Tavern JSON" })).toHaveValue(source);
    expect(screen.getByRole('status')).toHaveTextContent('north.json');
    expect((screen.getByLabelText("Select Tavern JSON file") as HTMLInputElement).files?.[0]).toBe(file);
    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));

    expect(screen.getByText("Complete worldbook")).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('/entries/7/extra');
    expect(onImport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: "Append (1)" }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'append',
      entries: [expect.objectContaining({ type: 'worldbook', sourceId: 7 })],
    })));
  });

  it('keeps newer pasted content when an earlier file read finishes late', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    let finishFileRead!: (value: ArrayBuffer) => void;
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

    await user.upload(screen.getByLabelText("Select Tavern JSON file"), file);
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: { value: pastedSource },
    });
    await act(async () => {
      finishFileRead(new TextEncoder().encode(staleSource).buffer);
    });

    expect(screen.getByRole('textbox', { name: "Paste Tavern JSON" })).toHaveValue(pastedSource);

    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));
    await user.click(screen.getByRole('button', { name: "Append (1)" }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith({
      mode: 'append',
      entries: [expect.objectContaining({
        type: 'regex',
        sourceId: '123e4567-e89b-42d3-a456-426614174002',
        content: expect.objectContaining({ scriptName: 'Pasted value', findRegex: 'current' }),
      })],
      onProgress: expect.any(Function),
    }));
  });

  it('does not preview or import the previous source while a replacement file is read', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    const sourceA = JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174003',
      scriptName: 'Source A',
      findRegex: 'a',
      placement: [2],
    });
    const sourceB = JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174004',
      scriptName: 'Source B',
      findRegex: 'b',
      placement: [2],
    });
    let finishFileRead!: (value: ArrayBuffer) => void;
    const file = new File([sourceB], 'b.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => new Promise<ArrayBuffer>((resolve) => {
        finishFileRead = resolve;
      }),
    });
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: { value: sourceA },
    });

    await user.upload(screen.getByLabelText("Select Tavern JSON file"), file);
    const previewButton = screen.getByRole('button', { name: "Preview conversion results" });
    expect(previewButton).toBeDisabled();
    fireEvent.click(previewButton);
    expect(screen.queryByRole('button', { name: "Append (1)" })).not.toBeInTheDocument();

    await act(async () => {
      finishFileRead(new TextEncoder().encode(sourceB).buffer);
    });
    expect(screen.getByRole('textbox', { name: "Paste Tavern JSON" })).toHaveValue(sourceB);

    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));
    await user.click(screen.getByRole('button', { name: "Append (1)" }));

    await waitFor(() => expect(onImport).toHaveBeenCalledExactlyOnceWith({
      mode: 'append',
      entries: [expect.objectContaining({
        sourceId: '123e4567-e89b-42d3-a456-426614174004',
        content: expect.objectContaining({ scriptName: 'Source B' }),
      })],
      onProgress: expect.any(Function),
    }));
  });

  it('shows a located JSON error and allows cancellation without a write', async () => {
    const user = userEvent.setup();
    const { onImport, onOpenChange } = renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: { value: '{\n  "entries": {' },
    });

    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));

    expect(screen.getByRole('alert')).toHaveTextContent(/line 2/iu);
    expect(screen.queryByRole('button', { name: /Append/ui })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Cancel import" }));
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
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify({
          scriptName: 'Many fields',
          findRegex: 'snow',
          placement: [2],
          ...unknownFields,
        }),
      },
    });

    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));

    const warningSummary = screen.getByRole('status', { name: "Conversions to check" });
    expect(warningSummary).toHaveTextContent("additional conversion warnings are not shown");
    expect(within(warningSummary).getAllByRole('listitem').length).toBeLessThanOrEqual(101);
  });

  it('requires a second destructive confirmation before replacing existing entries', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify({
          id: '123e4567-e89b-42d3-a456-426614174001',
          scriptName: 'Cleanup',
          findRegex: 'snow',
          placement: [2],
        }),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));
    await user.click(screen.getByRole('button', { name: "Continue replacement" }));

    let confirmation = screen.getByRole('dialog', { name: "Replace existing entries?" });
    expect(confirmation).toHaveTextContent("removes 2 existing entries");
    await user.click(within(confirmation).getByRole('button', { name: "Cancel" }));
    expect(onImport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: "Continue replacement" }));
    confirmation = screen.getByRole('dialog', { name: "Replace existing entries?" });
    await user.click(within(confirmation).getByRole('button', { name: "Confirm replacement" }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'replace',
      entries: [expect.objectContaining({ type: 'regex' })],
    })));
  });

  it('lists entries an import could not create and retries only those, appended', async () => {
    const user = userEvent.setup();
    const failed = {
      type: 'regex' as const,
      sourceId: '123e4567-e89b-42d3-a456-426614174005',
      content: {
        scriptName: 'Second', disabled: false, runOnEdit: false, findRegex: 'b', trimStrings: [],
        replaceString: '', placement: [2 as const], substituteRegex: 0, minDepth: null, maxDepth: null,
        markdownOnly: false, promptOnly: false,
      },
    };
    const onImport = vi.fn<TavernJsonImportDialogProps['onImport']>()
      .mockImplementationOnce(async ({ onProgress }) => {
        onProgress(1, 2);
        return [{ candidate: failed, error: new Error('upload failed') }];
      })
      .mockResolvedValueOnce([]);
    renderDialog({ onImport });
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify([
          { id: '123e4567-e89b-42d3-a456-426614174006', scriptName: 'First', findRegex: 'a', placement: [2] },
          { id: failed.sourceId, scriptName: 'Second', findRegex: 'b', placement: [2] },
        ]),
      },
    });
    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));
    await user.click(screen.getByRole('button', { name: "Append (2)" }));

    const failures = await screen.findByRole('alert', { name: "1 entries were not imported" });
    expect(failures).toHaveTextContent('Second');
    expect(screen.queryByRole('button', { name: "Return to edit" })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Retry failed entries" }));

    await waitFor(() => expect(onImport).toHaveBeenLastCalledWith(expect.objectContaining({
      mode: 'append',
      entries: [failed],
    })));
    await waitFor(() => expect(screen.queryByRole('alert', { name: "1 entries were not imported" })).not.toBeInTheDocument());
  });
});
