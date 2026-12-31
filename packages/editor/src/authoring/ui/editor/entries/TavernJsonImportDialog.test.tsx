/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import { entryTypeLabel } from './kinds/presentation';
import { messages } from './messages';
import { TavernJsonImportDialog, type TavernJsonImportDialogProps } from './TavernJsonImportDialog';

// CodeMirror does not run in jsdom; a textarea stands in with the same value contract.
vi.mock('@daoyuan/ui/text-code-editor', () => ({
  TextCodeEditor: ({ value, onChange, disabled, id, 'aria-label': label }: {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    id?: string;
    'aria-label'?: string;
  }) => (
    <textarea id={id} aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)} />
  ),
}));

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const pasteSource = () => fireEvent.click(screen.getByRole('button', { name: t('tavernimport.sourcePaste') }));
const pasteJson = () => screen.getByRole('textbox', { name: t('tavernjsonimportsession.pasteJsonExportedFromSillytavern') });
const fileInput = () => screen.getByLabelText(t('tavernimport.sourceFile'), { selector: 'input' });
const previewButton = () => screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') });
const appendButton = (count: number) => screen.getByRole('button', {
  name: t(count === 1 ? 'tavernimport.confirmAppendOne' : 'tavernimport.confirmAppend', { value1: count }),
});
const sourceHint = () => document.getElementById('tavern-json-import-source-hint');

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

function pendingFile(source: string, name: string): Readonly<{ file: File; finish: () => Promise<void> }> {
  let finishFileRead!: (value: ArrayBuffer) => void;
  const file = new File([source], name, { type: 'application/json' });
  Object.defineProperty(file, 'arrayBuffer', {
    value: () => new Promise<ArrayBuffer>((resolve) => {
      finishFileRead = resolve;
    }),
  });
  return {
    file,
    finish: async () => {
      await act(async () => {
        finishFileRead(new TextEncoder().encode(source).buffer);
      });
    },
  };
}

const existingEntries = [
  { type: 'worldbook' as const, localId: 0 },
  {
    type: 'regex' as const,
    localId: '123e4567-e89b-42d3-a456-426614174000',
  },
  // A replacement: an import that replaces removes it too.
  { type: 'character' as const, localId: null },
];

const contentSummary = { styleCount: 2, hasReadme: true };

function renderDialog(overrides: Partial<{
  contentSummary: TavernJsonImportDialogProps['contentSummary'];
  importing: boolean;
  open: boolean;
  onImport: TavernJsonImportDialogProps['onImport'];
}> = {}) {
  const onImport = vi.fn(overrides.onImport ?? (async () => []));
  const onOpenChange = vi.fn();
  render(
    <TavernJsonImportDialog
      existingEntries={existingEntries}
      contentSummary={overrides.contentSummary ?? contentSummary}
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
    const { unmount } = render(<LocaleProvider><TavernJsonImportDialog
      existingEntries={[]} contentSummary={contentSummary} importing={false} open scriptEditingEnabled onImport={vi.fn(async () => [])} onOpenChange={vi.fn()}
    /></LocaleProvider>);
    pasteSource();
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
      name: translate(messages, 'zh', 'tavernimport.confirmAppendOne'),
    })).toBeEnabled();
    unmount();
    setClientLocale('en');
  });

  it('starts on the file source and previews pasted JSON only from the paste source', () => {
    renderDialog();

    expect(screen.getByText(t('tavernimport.stepSource'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: new RegExp(t('tavernimport.dropTitle'), 'u') })).toBeEnabled();
    expect(previewButton()).toBeDisabled();
    pasteSource();
    expect(previewButton()).toBeDisabled();
    fireEvent.change(pasteJson(), { target: { value: '{}' } });
    expect(previewButton()).toBeEnabled();
  });

  it('associates unreadable file feedback with the file input', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.upload(fileInput(), unreadableFile());

    expect(fileInput()).toHaveAttribute('aria-invalid', 'true');
    expect(fileInput()).toHaveAccessibleDescription(expect.stringContaining(
      t('tavernjsonimportsession.theSelectedJsonFileCouldNotBeReadAs'),
    ));
    expect(screen.getByRole('alert')).toHaveTextContent('invalid.json');
  });

  it('recovers from an unreadable file when valid JSON is pasted', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.upload(fileInput(), unreadableFile());

    pasteSource();
    fireEvent.change(pasteJson(), { target: { value: '{}' } });

    expect(fileInput()).not.toHaveAttribute('aria-invalid', 'true');
    expect(sourceHint()).toHaveTextContent(t('tavernimport.nothingChanges'));
    expect(previewButton()).toBeEnabled();
  });

  describe('with a selected JSON file', () => {
    const source = JSON.stringify({
      entries: {
        7: {
          uid: 7,
          key: ['北冥', '雪原'],
          comment: 'North',
          content: 'Snow lore',
          useGroupScoring: false,
          extra: { provider: 'third-party' },
        },
        8: { uid: 8, key: ['天机阁'], comment: 'Pavilion', content: 'Records', useGroupScoring: false },
      },
    });

    it('reviews every entry with how it converts, without importing', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();

      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      expect(await screen.findByText(t('tavernimport.stepReview'))).toBeInTheDocument();
      expect(screen.getByText('north.json')).toBeInTheDocument();
      expect(screen.getByText(new RegExp(t('tavernimport.formatWorldbook'), 'u'))).toBeInTheDocument();
      const north = screen.getByText('North').closest('li')!;
      expect(north).toHaveTextContent(`${entryTypeLabel('worldbook', 'en')} · 北冥、雪原`);
      expect(within(north).getByText(t('tavernimport.statusConverted'))).toBeInTheDocument();
      const pavilion = screen.getByText('Pavilion').closest('li')!;
      expect(within(pavilion).getByText(t('tavernimport.statusReady'))).toBeInTheDocument();
      expect(screen.getByText(t('tavernimport.appendText', { value1: 2, value2: existingEntries.length }))).toBeInTheDocument();
      expect(onImport).not.toHaveBeenCalled();
    });

    it('counts the files the version will hold after the import', async () => {
      const user = userEvent.setup();
      renderDialog();

      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      // The manifest, the README, two stylesheets, three current entries and two new ones.
      expect(await screen.findByText(t('tavernimport.filesLeft', {
        value1: '9', value2: '4,608', value3: '4,599',
      }))).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.replace') }));
      expect(screen.getByText(t('tavernimport.filesLeft', {
        value1: '6', value2: '4,608', value3: '4,602',
      }))).toBeInTheDocument();
    });

    it('warns about too many files and still imports the entries', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog({ contentSummary: { styleCount: 4_602, hasReadme: true } });

      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      expect(await screen.findByText(t('tavernimport.filesOver', {
        value1: '4,609', value2: '4,608', value3: '1',
      }))).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: t('tavernimport.confirmAppend', { value1: 2 }) }));
      await waitFor(() => expect(onImport).toHaveBeenCalled());
    });

    it('filters the review by conversion status', async () => {
      const user = userEvent.setup();
      renderDialog();
      await user.upload(fileInput(), jsonFile(source, 'north.json'));
      const filters = await screen.findByRole('group', { name: t('tavernimport.show') });

      await user.click(within(filters).getByRole('button', { name: `${t('tavernimport.statusReady')}1` }));

      expect(screen.getByText('Pavilion')).toBeInTheDocument();
      expect(screen.queryByText('North')).not.toBeInTheDocument();
    });

    it('appends the reviewed entries', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      await user.click(await screen.findByRole('button', { name: t('tavernimport.confirmAppend', { value1: 2 }) }));

      await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'append',
        entries: [
          expect.objectContaining({ type: 'worldbook', sourceId: 7 }),
          expect.objectContaining({ type: 'worldbook', sourceId: 8 }),
        ],
      })));
    });

    it('goes back to the source to change the file', async () => {
      const user = userEvent.setup();
      renderDialog();
      await user.upload(fileInput(), jsonFile(source, 'north.json'));

      await user.click(await screen.findByRole('button', { name: t('tavernjsonimportsession.changeFile') }));

      expect(screen.getByText(t('tavernimport.stepSource'))).toBeInTheDocument();
    });
  });

  it('names a Regex 正则 in the Chinese review, as its file format does', async () => {
    const { unmount } = render(<LocaleProvider><TavernJsonImportDialog
      existingEntries={[]} contentSummary={contentSummary} importing={false} open scriptEditingEnabled onImport={vi.fn(async () => [])} onOpenChange={vi.fn()}
    /></LocaleProvider>);
    pasteSource();
    fireEvent.change(pasteJson(), { target: { value: JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174001', scriptName: '北冥', findRegex: 'snow', placement: [2],
    }) } });
    fireEvent.click(previewButton());
    const row = (await screen.findByText('北冥')).closest('li');
    expect(row).toHaveTextContent('Regex');
    act(() => { setClientLocale('zh'); });
    expect(row).toHaveTextContent('正则');
    expect(row).not.toHaveTextContent('Regex');
    unmount();
    setClientLocale('en');
  });

  it('keeps newer pasted content when an earlier file read finishes late', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    const stale = pendingFile(JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174001',
      scriptName: 'Stale file',
      findRegex: 'stale',
      placement: [2],
    }), 'stale.json');
    const pastedSource = JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174002',
      scriptName: 'Pasted value',
      findRegex: 'current',
      placement: [2],
    });

    await user.upload(fileInput(), stale.file);
    pasteSource();
    fireEvent.change(pasteJson(), { target: { value: pastedSource } });
    await stale.finish();

    expect(screen.getByText(t('tavernimport.stepSource'))).toBeInTheDocument();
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

  it('reviews only the replacement file once its read finishes', async () => {
    const user = userEvent.setup();
    const { onImport } = renderDialog();
    pasteSource();
    fireEvent.change(pasteJson(), { target: { value: JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174003', scriptName: 'Source A', findRegex: 'a', placement: [2],
    }) } });
    fireEvent.click(screen.getByRole('button', { name: t('tavernimport.sourceFile') }));
    const replacement = pendingFile(JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174004', scriptName: 'Source B', findRegex: 'b', placement: [2],
    }), 'b.json');

    await user.upload(fileInput(), replacement.file);
    expect(previewButton()).toBeDisabled();
    await replacement.finish();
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

  describe('with a JSON syntax error', () => {
    function previewInvalidJson() {
      const handlers = renderDialog();
      pasteSource();
      fireEvent.change(pasteJson(), { target: { value: '{\n  "entries": {' } });
      fireEvent.click(previewButton());
      return handlers;
    }

    it('marks the file not imported with the located error and offers no import', () => {
      previewInvalidJson();

      const row = screen.getByText(t('tavernimport.wholeFile')).closest('li')!;
      expect(row).toHaveTextContent(presentFindingCode({
        code: 'json-syntax',
        textRange: { start: { line: 2, column: 15 } },
      }, 'en'));
      expect(within(row).getByText(t('tavernimport.statusBlocked'))).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(t('tavernimport.blockedText'));
      expect(screen.getByRole('button', { name: t('tavernimport.confirmAppend', { value1: 0 }) })).toBeDisabled();
    });

    it('closes without a write', async () => {
      const user = userEvent.setup();
      const { onImport, onOpenChange } = previewInvalidJson();

      await user.click(screen.getByRole('button', { name: t('tavernimport.close') }));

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
    pasteSource();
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

    const row = screen.getByText('Many fields').closest('li')!;
    expect(row).toHaveTextContent(presentFindingCode({
      code: 'issues-omitted-warnings',
      parameters: { value1: 26 },
    }, 'en'));
    expect(row.querySelectorAll('.c-tavern-import__note').length).toBeLessThanOrEqual(101);
  });

  describe('replacing existing entries', () => {
    async function reviewReplacement(user: ReturnType<typeof userEvent.setup>) {
      pasteSource();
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
      await user.click(previewButton());
      await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.replace') }));
    }

    it('states how many entries the replacement removes and writes', async () => {
      const user = userEvent.setup();
      renderDialog();

      await reviewReplacement(user);

      expect(screen.getByText(t('tavernimport.replaceText', { value1: 1, value2: existingEntries.length }))).toBeInTheDocument();
    });

    it('replaces with the reviewed entries', async () => {
      const user = userEvent.setup();
      const { onImport } = renderDialog();
      await reviewReplacement(user);

      await user.click(screen.getByRole('button', { name: t('tavernimport.confirmReplaceOne') }));

      await waitFor(() => expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'replace',
        entries: [expect.objectContaining({ type: 'regex' })],
      })));
    });
  });

  it('shows progress while importing', async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    renderDialog({
      onImport: ({ onProgress }) => new Promise((resolve) => {
        onProgress(1, 2);
        finish = () => resolve([]);
      }),
    });
    pasteSource();
    fireEvent.change(pasteJson(), { target: { value: JSON.stringify([
      { id: '123e4567-e89b-42d3-a456-426614174006', scriptName: 'First', findRegex: 'a', placement: [2] },
      { id: '123e4567-e89b-42d3-a456-426614174007', scriptName: 'Second', findRegex: 'b', placement: [2] },
    ]) } });
    await user.click(previewButton());

    await user.click(appendButton(2));

    expect(await screen.findByText(t('tavernimport.importingProgress', { value1: 1, value2: 2 }))).toBeInTheDocument();
    await act(async () => { finish(); });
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
    const notImported = t('tavernjsonimportsession.entriesNotImportedOne');

    async function importWithOneFailure(user: ReturnType<typeof userEvent.setup>) {
      const onImport = vi.fn<TavernJsonImportDialogProps['onImport']>()
        .mockImplementationOnce(async ({ onProgress }) => {
          onProgress(1, 2);
          return [{ candidate: failed, error: new Error('upload failed') }];
        })
        .mockResolvedValueOnce([]);
      const { onOpenChange } = renderDialog({ onImport });
      pasteSource();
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
      return { onImport, onOpenChange };
    }

    it('lists the entries the import could not create and offers no way back to editing', async () => {
      const user = userEvent.setup();
      await importWithOneFailure(user);

      expect(await screen.findByRole('alert', { name: notImported })).toHaveTextContent('Second');
      expect(screen.getByText(t('tavernimport.doneTitleOne'))).toBeInTheDocument();
      expect(screen.getByText(t('tavernimport.doneNotImportedOne'))).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('tavernjsonimportsession.returnToEdit') })).not.toBeInTheDocument();
    });

    it('closes to the entries', async () => {
      const user = userEvent.setup();
      const { onOpenChange } = await importWithOneFailure(user);

      await user.click(await screen.findByRole('button', { name: t('tavernimport.closeDone') }));

      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('retries only the failed entries, appended', async () => {
      const user = userEvent.setup();
      const { onImport } = await importWithOneFailure(user);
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
