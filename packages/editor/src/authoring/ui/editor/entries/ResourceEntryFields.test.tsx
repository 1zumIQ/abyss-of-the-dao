/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import type { DraftRegexEntryReference } from '@daoyuan/domain/entry-content/resource';

import { messages } from './messages';
import { ResourceEntryFields, type ResourceEntryFieldsProps } from './ResourceEntryFields';

// Tooltips measure their trigger; jsdom has no ResizeObserver.
vi.stubGlobal('ResizeObserver', class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
});

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
const nameField = () => screen.getByRole('textbox', { name: t('resourceentry.name') });
const enabledSwitch = () => screen.getByRole('switch', { name: t('resourceentry.enabledByDefault') });
const chooseFile = () => screen.getByRole('button', { name: t('resourceentry.chooseReplacementFile') });
const replaceInput = () => screen.getByLabelText(t('resourceentry.replaceResource'));

/** The value listed under a resource fact's term. */
function fact(term: string): HTMLElement {
  const index = screen.getAllByRole('term').findIndex((element) => element.textContent === term);
  return screen.getAllByRole('definition')[index]!;
}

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

  it('saves a new name as metadata', () => {
    const props = renderFields();
    fireEvent.change(nameField(), { target: { value: 'Tidy' } });
    expect(props.update).toHaveBeenLastCalledWith({ ...entry, name: 'Tidy' });
  });

  it('saves the default switch as metadata', async () => {
    const props = renderFields();
    await userEvent.click(enabledSwitch());
    expect(props.update).toHaveBeenLastCalledWith({ ...entry, enabled: false });
  });

  it('shows the resource source, hash and size', () => {
    renderFields();
    expect(fact(t('resourceentry.source'))).toHaveTextContent(t('resourceentry.uploadedForThisDraft'));
    expect(fact(t('resourceentry.contentHash'))).toHaveTextContent('abababababab');
    expect(fact(t('resourceentry.size'))).toHaveTextContent(t('resourceentry.sizeKib', { value1: '2' }));
  });

  it('shows the full content hash in a tooltip', async () => {
    renderFields();
    fireEvent.focus(screen.getByText('abababababab'));
    expect((await screen.findAllByText(blobId)).length).toBeGreaterThan(0);
  });

  it('keeps every control read-only when the entry is not editable', () => {
    renderFields({ editable: false });
    expect(nameField()).toBeDisabled();
    expect(enabledSwitch()).toBeDisabled();
    expect(chooseFile()).toBeDisabled();
  });

  it('reads the source only when the author opens it', async () => {
    api.getEntrySource.mockResolvedValue({
      draftId, revision: 3, entryId, contentVersion: 2,
      entry: { type: 'regex', content: { id: localId, scriptName: 'Cleanup', findRegex: 'snow' } },
    });
    renderFields();
    expect(api.getEntrySource).not.toHaveBeenCalled();

    await userEvent.click(screen.getByText(t('resourceentry.viewSource')));

    expect(await screen.findByText(/"findRegex": "snow"/u)).toBeInTheDocument();
    expect(api.getEntrySource).toHaveBeenCalledExactlyOnceWith(draftId, entryId);
  });

  it('replaces the resource with one exported entry of the same kind', async () => {
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(
      replaceInput(),
      jsonFile({ id: localId, scriptName: 'Exported', findRegex: 'rain', placement: [2] }),
    );
    await waitFor(() => expect(props.replace).toHaveBeenCalledOnce());
    expect(JSON.parse(vi.mocked(props.replace).mock.calls[0]![0])).toMatchObject({
      id: localId,
      scriptName: 'Exported',
      findRegex: 'rain',
    });
    expect(await screen.findByText(t('resourceentry.replaced'))).toBeInTheDocument();
  });

  it('keeps the resource and says so when the file importer could not be loaded', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('@daoyuan/editor/domain/tavern-json-import', () => { throw new TypeError('Failed to fetch'); });
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(replaceInput(), jsonFile({ scriptName: 'Exported', findRegex: 'rain', placement: [2] }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t('pagepart.couldNotLoad'));
    expect(chooseFile()).toBeEnabled();
    expect(props.replace).not.toHaveBeenCalled();
    vi.doUnmock('@daoyuan/editor/domain/tavern-json-import');
    reported.mockRestore();
  });

  it.each([0, 1])('reports the entry or string limit before replacing oversized Regex content (%i extra bytes)', async (extra) => {
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(replaceInput(), jsonFile({
      scriptName: 'Exported', findRegex: 'rain', placement: [2], replaceString: 'x'.repeat(6 * 1024 * 1024 + extra),
    }));
    expect(props.replace).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', {
      name: tUi('viewFeedback', { label: t('resourceentry.replaceResource'), tone: tUi('error') }),
    }));
    expect(screen.getByRole('dialog')).toHaveTextContent(extra ? /JSON string.*6 MiB/u : /6 MiB.*metadata/u);
  });

  it('refuses a file that is not exactly one entry of the same kind', async () => {
    const user = userEvent.setup();
    const props = renderFields();
    await user.upload(
      replaceInput(),
      jsonFile({ entries: { 1: { uid: 1, key: ['snow'], content: 'Snow', comment: 'Lore' } } }),
    );
    expect(props.replace).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', {
      name: tUi('viewFeedback', { label: t('resourceentry.replaceResource'), tone: tUi('error') }),
    }));
    expect(screen.getByRole('dialog')).toHaveTextContent(t('resourceentry.replaceNeedsOneEntry'));
  });

  describe('while a replacement file is read', () => {
    async function startRead(user: ReturnType<typeof userEvent.setup>) {
      let rejectRead!: (error: Error) => void;
      const file = new File(['unreadable'], 'export.json', { type: 'application/json' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => new Promise<ArrayBuffer>((_, reject) => { rejectRead = reject; }),
      });
      await user.upload(replaceInput(), file);
      return rejectRead;
    }

    it('shows pending feedback', async () => {
      const user = userEvent.setup();
      renderFields();

      await startRead(user);

      expect(screen.getByRole('button', { name: t('resourceentry.replacing') })).toBeDisabled();
    });

    it('restores the action and reports a read failure', async () => {
      const user = userEvent.setup();
      const props = renderFields();
      const rejectRead = await startRead(user);

      await act(async () => { rejectRead(new Error('read failed')); });

      expect(chooseFile()).toBeEnabled();
      expect(screen.getByRole('alert')).toHaveTextContent(t('resourceentry.replaceFileUnreadable'));
      expect(props.replace).not.toHaveBeenCalled();
    });
  });
});
