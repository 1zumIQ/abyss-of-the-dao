/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_EDITOR_ENTRY_MAX_BYTES } from '@daoyuan/editor/authoring/domain';
import { formatBytes } from '@daoyuan/editor/authoring/ui/editor/assets/asset-files';

import { ScriptFileUpload } from './ScriptFileUpload';

describe('ScriptFileUpload', () => {
  it('opens a compact upload dialog and reads a dropped file', async () => {
    const onImport = vi.fn();
    render(<ScriptFileUpload disabled={false} id="data" kind="json" onImport={onImport} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload JSON file' }));
    expect(screen.getByRole('dialog', { name: 'Upload JSON' })).toHaveTextContent(formatBytes(WORKSHOP_EDITOR_ENTRY_MAX_BYTES));
    fireEvent.drop(screen.getByRole('button', { name: 'Drop a JSON file here' }), {
      dataTransfer: { files: [new File(['{"theme":"dawn"}'], 'data.json')] },
    });
    await waitFor(() => expect(onImport).toHaveBeenCalledWith('{"theme":"dawn"}'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reads a selected UTF-8 file and reports type and encoding errors without replacing content', async () => {
    const onImport = vi.fn();
    render(<ScriptFileUpload disabled={false} id="code" kind="javascript" onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Upload JavaScript file' }));
    const input = screen.getByLabelText('Select JavaScript file');
    fireEvent.change(input, { target: { files: [new File(['return 1;'], 'code.js')] } });
    await waitFor(() => expect(onImport).toHaveBeenCalledWith('return 1;'));
    fireEvent.click(screen.getByRole('button', { name: 'Upload JavaScript file' }));
    const reopenedInput = screen.getByLabelText('Select JavaScript file');
    fireEvent.change(reopenedInput, { target: { files: [new File(['{}'], 'data.json')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('matching extension');
    fireEvent.change(reopenedInput, { target: { files: [new File([new Uint8Array([0xff])], 'bad.js')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read as UTF-8');
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it('offers exactly the shared entry budget: accepts that size and rejects one byte more', async () => {
    const onImport = vi.fn();
    const sizedFile = (size: number) => {
      const file = new File(['return 1;'], 'code.js');
      Object.defineProperty(file, 'size', { value: size });
      Object.defineProperty(file, 'arrayBuffer', {
        value: async () => new TextEncoder().encode('return 1;').buffer,
      });
      return file;
    };
    render(<ScriptFileUpload disabled={false} id="code" kind="javascript" onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Upload JavaScript file' }));
    fireEvent.change(screen.getByLabelText('Select JavaScript file'), {
      target: { files: [sizedFile(WORKSHOP_EDITOR_ENTRY_MAX_BYTES + 1)] },
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(formatBytes(WORKSHOP_EDITOR_ENTRY_MAX_BYTES));
    expect(onImport).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Select JavaScript file'), {
      target: { files: [sizedFile(WORKSHOP_EDITOR_ENTRY_MAX_BYTES)] },
    });
    await waitFor(() => expect(onImport).toHaveBeenCalledWith('return 1;'));
  });

  it('cancels an in-flight read when the upload dialog closes', async () => {
    const onImport = vi.fn();
    let finishRead: ((buffer: ArrayBuffer) => void) | undefined;
    const file = new File(['return 1;'], 'code.js');
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => new Promise<ArrayBuffer>((resolve) => { finishRead = resolve; }),
    });

    render(<ScriptFileUpload disabled={false} id="code" kind="javascript" onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Upload JavaScript file' }));
    fireEvent.change(screen.getByLabelText('Select JavaScript file'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => {
      finishRead!(new TextEncoder().encode('return 1;').buffer);
    });
    expect(onImport).not.toHaveBeenCalled();
  });
});
