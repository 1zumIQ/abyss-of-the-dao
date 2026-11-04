/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DraftRegexEntryReference } from '@daoyuan/domain/entry-content/resource';

import { ResourceEntryFields, type ResourceEntryFieldsProps } from './ResourceEntryFields';

const api = vi.hoisted(() => ({ getEntrySource: vi.fn() }));
vi.mock('../../api/entries', () => api);

const draftId = '019f7920-0000-7000-8000-000000000001';
const entryId = 'entry_019f7920-0000-7000-8000-000000000005';
const localId = '550e8400-e29b-41d4-a716-446655440000';
const blobId = `sha256:${'ab'.repeat(32)}`;

const entry: DraftRegexEntryReference = {
  type: 'regex',
  name: 'Cleanup',
  enabled: true,
  localId,
  source: {
    kind: 'draft_private',
    privateObjectId: '019f7920-0000-7000-8000-000000000010',
    blobId,
    byteLength: 2048,
  },
};

function renderFields(overrides: Partial<ResourceEntryFieldsProps> = {}) {
  const props: ResourceEntryFieldsProps = {
    entry,
    draftId,
    entryId,
    idPrefix: 'resource-test',
    editable: true,
    scriptEditingEnabled: false,
    update: vi.fn(),
    replace: vi.fn(async () => 'attached' as const),
    ...overrides,
  };
  render(<ResourceEntryFields {...props} />);
  return props;
}

function jsonFile(value: unknown): File {
  const text = JSON.stringify(value);
  const file = new File([text], 'export.json', { type: 'application/json' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(text).buffer });
  return file;
}

describe('ResourceEntryFields', () => {
  beforeEach(() => {
    api.getEntrySource.mockReset();
  });

  it('edits the name and default switch as metadata and shows the resource facts', async () => {
    const props = renderFields();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Tidy' } });
    expect(props.update).toHaveBeenLastCalledWith({ ...entry, name: 'Tidy' });
    await userEvent.click(screen.getByRole('switch', { name: 'Enabled by default' }));
    expect(props.update).toHaveBeenLastCalledWith({ ...entry, enabled: false });
    expect(screen.getByText('Uploaded for this draft')).toBeInTheDocument();
    expect(screen.getByText('abababababab')).toHaveAttribute('title', blobId);
    expect(screen.getByText('2 KiB')).toBeInTheDocument();
  });

  it('keeps every control read-only when the entry is not editable', () => {
    renderFields({ editable: false });
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Enabled by default' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose replacement file' })).toBeDisabled();
  });

  it('reads the source only when the author opens it', async () => {
    api.getEntrySource.mockResolvedValue({
      draftId, revision: 3, entryId, contentVersion: 2,
      entry: { type: 'regex', content: { id: localId, scriptName: 'Cleanup', findRegex: 'snow' } },
    });
    renderFields();
    expect(api.getEntrySource).not.toHaveBeenCalled();
    const details = screen.getByText('View source (read-only)').closest('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(await screen.findByText(/"findRegex": "snow"/u)).toBeInTheDocument();
    expect(api.getEntrySource).toHaveBeenCalledExactlyOnceWith(draftId, entryId);
  });

  it('replaces the resource with one exported entry of the same kind', async () => {
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(
      screen.getByLabelText('Replace resource'),
      jsonFile({ id: localId, scriptName: 'Exported', findRegex: 'rain', placement: [2] }),
    );
    await waitFor(() => expect(props.replace).toHaveBeenCalledOnce());
    expect(JSON.parse(vi.mocked(props.replace).mock.calls[0]![0])).toMatchObject({
      id: localId,
      scriptName: 'Exported',
      findRegex: 'rain',
    });
    expect(await screen.findByText('Resource replaced.')).toBeInTheDocument();
  });

  it('refuses a file that is not exactly one entry of the same kind', async () => {
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(
      screen.getByLabelText('Replace resource'),
      jsonFile({ entries: { 1: { uid: 1, key: ['snow'], content: 'Snow', comment: 'Lore' } } }),
    );
    expect(props.replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'View Replace resource error' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('exactly one importable entry of this type');
  });

  it('shows pending feedback while reading and restores the action after a read failure', async () => {
    const user = userEvent.setup();
    const props = renderFields();
    let rejectRead!: (error: Error) => void;
    const file = new File(['unreadable'], 'export.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => new Promise<ArrayBuffer>((_, reject) => { rejectRead = reject; }),
    });

    await user.upload(screen.getByLabelText('Replace resource'), file);
    expect(screen.getByRole('button', { name: 'Replacing…' })).toBeDisabled();
    await act(async () => { rejectRead(new Error('read failed')); });

    expect(screen.getByRole('button', { name: 'Choose replacement file' })).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent('UTF-8');
    expect(props.replace).not.toHaveBeenCalled();
  });
});
