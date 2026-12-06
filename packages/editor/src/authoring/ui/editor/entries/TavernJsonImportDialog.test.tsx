/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import { uiMessages } from '@daoyuan/ui/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { TavernJsonImportDialog, type TavernJsonImportDialogProps } from './TavernJsonImportDialog';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
// The Workshop shell catalog owns ConfirmDialog's default cancel label.
const confirmDialogCancel = translate(workshopShellMessages, 'en', 'confirmdialog.cancel');
const pasteJson = () => screen.getByRole('textbox', { name: t('tavernjsonimportsession.pasteTavernJson') });
const fileInput = () => screen.getByLabelText(t('tavernjsonimportsession.selectTavernJsonFile'));
const previewButton = () => screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') });
const appendButton = (count: number) => screen.getByRole('button', {
  name: t('tavernjsonimportsession.appendEntries', { value1: count }),
});

function jsonFile(source: string, name: string): File {
  const file = new File([source], name, { type: 'application/json' });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new TextEncoder().encode(source).buffer,
  });
  return file;
}

function unreadableFile(): File {
  const file = new File(['invalid bytes'], 'invalid.json', { type: 'application/json' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => { throw new Error('read failed'); } });
  return file;
}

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
    const located = (locale: Locale) => presentFindingCode({
      code: 'script_dynamic_import_unsupported',
      textRange: { start: { line: 1, column: 1 } },
    }, locale);
    const { unmount } = render(<LocaleProvider initialLocale="en"><TavernJsonImportDialog
      existingEntries={[]} importing={false} open scriptEditingEnabled onImport={vi.fn(async () => [])} onOpenChange={vi.fn()}
    /></LocaleProvider>);
    fireEvent.change(pasteJson(), { target: { value: JSON.stringify({
      type: 'script', enabled: true, name: '作者脚本', content: "import('https://example.test/repo@main/panel.js')",
      info: '', button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
    }) } });
    fireEvent.click(previewButton());
    expect(await screen.findByText(located('en'))).toBeInTheDocument();
    // The rule's own diagnostic prose never reaches the author.
    expect(screen.queryByText(/Dynamic import\(\) loads another module/u)).not.toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(located('zh'))).toBeInTheDocument();
    expect(screen.queryByText(located('en'))).not.toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: translate(messages, 'zh', 'tavernjsonimportsession.appendEntries', { value1: 1 }),
    })).toBeEnabled();
    unmount();
    setClientLocale('en');
  });

  it('associates unreadable file feedback with the file input', async () => {
    const user = userEvent.setup();
    renderDialog();
    const fileFeedback = { label: t('tavernjsonimportsession.tavernJsonFile'), tone: tUi('error') };

    await user.upload(fileInput(), unreadableFile());

    expect(fileInput()).toHaveAttribute('aria-invalid', 'true');
    expect(fileInput()).toHaveAccessibleDescription();
    await user.click(screen.getByRole('button', { name: tUi('viewFeedback', fileFeedback) }));
    expect(screen.getByRole('dialog', { name: tUi('feedbackDetails', fileFeedback) }))
      .toHaveTextContent(t('tavernjsonimportsession.theSelectedJsonFileCouldNotBeReadAs'));
  });

  it('recovers from an unreadable file when valid JSON is pasted', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.upload(fileInput(), unreadableFile());

    fireEvent.change(pasteJson(), { target: { value: '{}' } });

    expect(fileInput()).not.toHaveAttribute('aria-invalid', 'true');
    expect(previewButton()).toBeEnabled();
  });

  describe('with a selected JSON file', () => {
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

    it('fills the shared source from the file', async () => {
      const user = userEvent.setup();
      renderDialog();
      const file = jsonFile(source, 'north.json');

      await user.upload(fileInput(), file);

      expect(pasteJson()).toHaveValue(source);
      expect(screen.getByRole('status')).toHaveTextContent('north.json');
      expect((fileInput() as HTMLInputElement).files?.[0]).toBe(file);
    });

    it('previews the file without importing it', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      await user.click(previewButton());

      expect(screen.getByText(t('formatCopy.completeWorldbook'))).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('/entries/7/extra');
      expect(onImport).not.toHaveBeenCalled();
    });

    it('appends the previewed entries after confirmation', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      await user.upload(fileInput(), jsonFile(source, 'north.json'));
      await user.click(previewButton());

      await user.click(appendButton(1));

      await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'append',
        entries: [expect.objectContaining({ type: 'worldbook', sourceId: 7 })],
      })));
    });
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

    await user.upload(fileInput(), file);
    fireEvent.change(pasteJson(), {
      target: { value: pastedSource },
    });
    await act(async () => {
      finishFileRead(new TextEncoder().encode(staleSource).buffer);
    });

    expect(pasteJson()).toHaveValue(pastedSource);

    await user.click(previewButton());
    await user.click(appendButton(1));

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

  describe('while a replacement file is read', () => {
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

    async function startReplacementRead(user: ReturnType<typeof userEvent.setup>) {
      let finishFileRead!: (value: ArrayBuffer) => void;
      const file = new File([sourceB], 'b.json', { type: 'application/json' });
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => new Promise<ArrayBuffer>((resolve) => {
          finishFileRead = resolve;
        }),
      });
      fireEvent.change(pasteJson(), { target: { value: sourceA } });
      await user.upload(fileInput(), file);
      return async () => {
        await act(async () => {
          finishFileRead(new TextEncoder().encode(sourceB).buffer);
        });
      };
    }

    it('does not preview the previous source', async () => {
      const user = userEvent.setup();
      renderDialog();
      await startReplacementRead(user);

      expect(previewButton()).toBeDisabled();
      fireEvent.click(previewButton());

      expect(screen.queryByRole('button', {
        name: t('tavernjsonimportsession.appendEntries', { value1: 1 }),
      })).not.toBeInTheDocument();
    });

    it('imports only the replacement once its read finishes', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      const finishRead = await startReplacementRead(user);

      await finishRead();
      expect(pasteJson()).toHaveValue(sourceB);
      await user.click(previewButton());
      await user.click(appendButton(1));

      await waitFor(() => expect(onImport).toHaveBeenCalledExactlyOnceWith({
        mode: 'append',
        entries: [expect.objectContaining({
          sourceId: '123e4567-e89b-42d3-a456-426614174004',
          content: expect.objectContaining({ scriptName: 'Source B' }),
        })],
        onProgress: expect.any(Function),
      }));
    });
  });

  describe('with a JSON syntax error', () => {
    function previewInvalidJson() {
      const handlers = renderDialog();
      fireEvent.change(pasteJson(), { target: { value: '{\n  "entries": {' } });
      fireEvent.click(previewButton());
      return handlers;
    }

    it('shows the located error without offering an import', () => {
      previewInvalidJson();

      expect(screen.getByRole('alert')).toHaveTextContent(presentFindingCode({
        code: 'json-syntax',
        textRange: { start: { line: 2, column: 15 } },
      }, 'en'));
      expect(screen.queryByRole('button', {
        name: new RegExp(`^${t('tavernjsonimportsession.append')}`, 'u'),
      })).not.toBeInTheDocument();
    });

    it('closes without a write when cancelled', async () => {
      const user = userEvent.setup();
      const { onImport, onOpenChange } = previewInvalidJson();

      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.cancelImport') }));

      expect(onImport).not.toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('shows a bounded summary when the source contains many conversion warnings', async () => {
    const user = userEvent.setup();
    renderDialog();
    const unknownFields = Object.fromEntries(Array.from(
      { length: 125 },
      (_, index) => [`unknown${index}`, true],
    ));
    fireEvent.change(pasteJson(), {
      target: {
        value: JSON.stringify({
          scriptName: 'Many fields',
          findRegex: 'snow',
          placement: [2],
          ...unknownFields,
        }),
      },
    });

    await user.click(previewButton());

    const warningSummary = screen.getByRole('status', { name: t('tavernjsonimportsession.conversionsToCheck') });
    expect(warningSummary).toHaveTextContent(presentFindingCode({
      code: 'issues-omitted-warnings',
      parameters: { value1: 26 },
    }, 'en'));
    expect(within(warningSummary).getAllByRole('listitem').length).toBeLessThanOrEqual(101);
  });

  describe('replacing existing entries', () => {
    async function openReplacementConfirmation(user: ReturnType<typeof userEvent.setup>) {
      fireEvent.change(pasteJson(), {
        target: {
          value: JSON.stringify({
            id: '123e4567-e89b-42d3-a456-426614174001',
            scriptName: 'Cleanup',
            findRegex: 'snow',
            placement: [2],
          }),
        },
      });
      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.replace') }));
      await user.click(previewButton());
      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.continueReplacement') }));
      return screen.getByRole('dialog', { name: t('replaceExistingEntries2') });
    }

    it('states how many entries a confirmed replacement removes', async () => {
      const user = userEvent.setup();
      renderDialog();

      const confirmation = await openReplacementConfirmation(user);

      expect(confirmation).toHaveTextContent(t(
        'tavernjsonimportsession.thisRemovesExistingEntriesAndAddsImportedEntriesOther',
        { value1: existingEntries.length, value2: 1 },
      ));
    });

    it('writes nothing when the second confirmation is cancelled', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      const confirmation = await openReplacementConfirmation(user);

      await user.click(within(confirmation).getByRole('button', { name: confirmDialogCancel }));

      expect(onImport).not.toHaveBeenCalled();
    });

    it('replaces only after the second confirmation', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      const confirmation = await openReplacementConfirmation(user);

      await user.click(within(confirmation).getByRole('button', {
        name: t('tavernjsonimportsession.confirmReplacement'),
      }));

      await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'replace',
        entries: [expect.objectContaining({ type: 'regex' })],
      })));
    });
  });

  describe('when an import leaves entries behind', () => {
    const failed = {
      type: 'regex' as const,
      sourceId: '123e4567-e89b-42d3-a456-426614174005',
      content: {
        scriptName: 'Second', disabled: false, runOnEdit: false, findRegex: 'b', trimStrings: [],
        replaceString: '', placement: [2 as const], substituteRegex: 0, minDepth: null, maxDepth: null,
        markdownOnly: false, promptOnly: false,
      },
    };
    const notImported = t('tavernjsonimportsession.entriesNotImported', { value1: 1 });

    async function importWithOneFailure(user: ReturnType<typeof userEvent.setup>) {
      const onImport = vi.fn<TavernJsonImportDialogProps['onImport']>()
        .mockImplementationOnce(async ({ onProgress }) => {
          onProgress(1, 2);
          return [{ candidate: failed, error: new Error('upload failed') }];
        })
        .mockResolvedValueOnce([]);
      renderDialog({ onImport });
      fireEvent.change(pasteJson(), {
        target: {
          value: JSON.stringify([
            { id: '123e4567-e89b-42d3-a456-426614174006', scriptName: 'First', findRegex: 'a', placement: [2] },
            { id: failed.sourceId, scriptName: 'Second', findRegex: 'b', placement: [2] },
          ]),
        },
      });
      await user.click(previewButton());
      await user.click(appendButton(2));
      return onImport;
    }

    it('lists the entries the import could not create and offers no way back to editing', async () => {
      const user = userEvent.setup();
      await importWithOneFailure(user);

      expect(await screen.findByRole('alert', { name: notImported })).toHaveTextContent('Second');
      expect(screen.queryByRole('button', { name: t('tavernjsonimportsession.returnToEdit') })).not.toBeInTheDocument();
    });

    it('retries only the failed entries, appended', async () => {
      const user = userEvent.setup();
      const onImport = await importWithOneFailure(user);
      await screen.findByRole('alert', { name: notImported });

      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.retryFailedEntries') }));

      await waitFor(() => expect(onImport).toHaveBeenLastCalledWith(expect.objectContaining({
        mode: 'append',
        entries: [failed],
      })));
      await waitFor(() => expect(screen.queryByRole('alert', { name: notImported })).not.toBeInTheDocument());
    });
  });
});
