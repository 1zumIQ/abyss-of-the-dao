/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from '@daoyuan/rules/entry';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import { uiMessages } from '@daoyuan/ui/messages';
import type { WebMcpRegisterToolOptions, WebMcpTool } from '@daoyuan/webmcp/registration';

import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import { messages as componentMessages } from '@daoyuan/editor/ui/messages';
import {
  type WorkshopAuthoringEntryList,
  type WorkshopAuthoringEntryReadModel,
  type WorkshopAuthoringEditorRelationsV1,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import { messages as authoringMessages } from '../../messages';
import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftCoordinator,
} from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { AutosaveStatus } from '../AutosaveStatus';
import { EntryWorkspace } from './EntryWorkspace';
import { EntryEditor } from './EntryEditor';
import { messages } from './messages';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAuthoring = (key: keyof typeof authoringMessages.en, parameters?: MessageParameters) =>
  translate(authoringMessages, 'en', key, parameters);
const tComponent = (key: keyof typeof componentMessages.en, parameters?: MessageParameters) =>
  translate(componentMessages, 'en', key, parameters);
const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
// workshop-client does not export its shell catalog, which owns ConfirmDialog's default cancel label.
const confirmDialogCancel = 'Cancel';
// @daoyuan/ui keeps the Markdown view tab labels private to MarkdownViewTabs.
const markdownSourceView = 'Source';
const markdownPreviewView = 'Preview';

const keywordDeleteName = (keyword: string) => tComponent('stringchips.delete', {
  value1: tComponent('keywordchips.keyword'),
  value2: keyword,
});
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const api = vi.hoisted(() => ({
  convertEntry: vi.fn(),
  createEntry: vi.fn(),
  deleteEntry: vi.fn(),
  deleteEntries: vi.fn(),
  disableEntryRecursion: vi.fn(),
  getAssets: vi.fn(),
  attachEntryContent: vi.fn(),
  cancelEntryContentUpload: vi.fn(async () => undefined),
  getEntry: vi.fn(),
  getEntryList: vi.fn(),
  getEntrySource: vi.fn(),
  prepareEntryContent: vi.fn(),
  getRelationsSection: vi.fn(),
  importEntries: vi.fn(),
  reorderEntries: vi.fn(),
  updateEntry: vi.fn(),
  updateEntryMetadata: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));

vi.mock('../../api/entries', () => api);
vi.mock('../../api/relations', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/relations')>(),
  getRelationsSection: api.getRelationsSection,
}));
vi.mock('../../api/assets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/assets')>(),
  getAssets: api.getAssets,
}));
vi.mock('../../api/entry-content-upload', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/entry-content-upload')>(),
  attachEntryContent: api.attachEntryContent,
  cancelEntryContentUpload: api.cancelEntryContentUpload,
  prepareEntryContent: api.prepareEntryContent,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));

const draftId = '019f7920-0000-7000-8000-000000000001';
const entryA = 'entry_019f7920-0000-7000-8000-000000000002';
const entryB = 'entry_019f7920-0000-7000-8000-000000000003';
const entryC = 'entry_019f7920-0000-7000-8000-000000000004';
const regexA = 'entry_019f7920-0000-7000-8000-000000000005';
const regexB = 'entry_019f7920-0000-7000-8000-000000000006';
const newEntryId = 'entry_019f7920-0000-7000-8000-000000000007';
const portraitAssetId = 'asset_019f7920-0000-7000-8000-000000000009';
const regexLocalA = '550e8400-e29b-41d4-a716-446655440000';
const regexLocalB = '550e8400-e29b-41d4-a716-446655440001';

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

async function waitForWithFakeTimers(assertion: () => void): Promise<void> {
  // vi.waitFor advances fake timers while polling. Keep that clock movement
  // inside React's transaction so every resulting UI update is observable.
  await act(() => vi.waitFor(assertion));
}

const initialEntries: WorkshopAuthoringEntryList['entries'] = [
  { entryId: entryA, type: 'worldbook', localId: 0, label: 'A', order: 0 },
  { entryId: entryB, type: 'character', localId: 1, label: 'B', order: 1 },
  { entryId: entryC, type: 'worldbook', localId: 2, label: 'C', order: 2 },
  { entryId: regexA, type: 'regex', localId: regexLocalA, label: 'Regex A', order: 0 },
  { entryId: regexB, type: 'regex', localId: regexLocalB, label: 'Regex B', order: 1 },
];

function entryList(
  revision = 1,
  entries: WorkshopAuthoringEntryList['entries'] = initialEntries,
): WorkshopAuthoringEntryList {
  return { draftId, revision, contentVersion: 2, entries };
}

function entryReadModel(
  entryId: string,
  label: string,
  revision: number,
): WorkshopAuthoringEntryReadModel {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Entry workspace test'),
    { type: 'worldbook', label },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry || entry.type === 'script') throw new TypeError('Expected an entry fixture');
  return { draftId, revision, contentVersion: 2, entryId, entry };
}

function characterEntryReadModel(
  entryId: string,
  label: string,
  revision: number,
): WorkshopAuthoringEntryReadModel {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Character workspace test'),
    { type: 'character', label },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry || entry.type === 'script') throw new TypeError('Expected a character entry fixture');
  return { draftId, revision, contentVersion: 2, entryId, entry };
}

function recursiveEntryReadModel(): WorkshopAuthoringEntryReadModel {
  const model = entryReadModel(entryA, 'A', 1);
  if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
  model.entry.content.worldbook.extensions.prevent_recursion = false;
  return model;
}

function entryWithImages(): WorkshopAuthoringEntryReadModel {
  const model = entryReadModel(entryA, 'A', 1);
  if (model.entry.type === 'regex' || model.entry.type === 'script') {
    throw new TypeError('Expected an entity entry fixture');
  }
  return {
    ...model,
    entry: {
      ...model.entry,
      content: {
        ...model.entry.content,
        images: [{
          assetId: null,
          theme: 'day',
          tags: ['light'],
          comment: 'Day scene',
        }, {
          assetId: null,
          theme: 'night',
          tags: ['dark'],
          comment: 'Night scene',
        }],
      },
    },
  };
}

type ReviewFeedback = Readonly<{ entryId: string; pointer: string; message: string }>;

/** An editor read model; review feedback reaches the fields through the real issue provider. */
function editorReadModel(feedback: readonly ReviewFeedback[] = []): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: { packageRecordId: draftId, packageId: 'mod:test', packageType: 'mod', slug: 'test', removedAt: null },
    stage: 'draft',
    draft: { draftId, revision: 1, displayName: 'Entry workspace test', frozen: false, updatedAt: '2026-10-25T00:00:00Z' },
    contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: initialEntries.length, assetCount: 0, styleCount: 0, hasReadme: false },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    submission: null,
    rejection: feedback.length === 0 ? null : {
      reason: 'Changes requested',
      feedback: feedback.map(({ entryId, pointer, message }, index) => ({
        source: 'review' as const,
        feedbackId: `019f7920-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`,
        code: 'entry_content_invalid',
        message,
        locator: { area: 'entries' as const, pointer, target: { kind: 'entry' as const, entryId } },
        relatedLocators: [],
      })),
    },
    publication: null,
    permissions: {
      canEdit: true, canValidate: true, canSubmit: false, canDeletePackage: true,
      canCreateRejectedRevision: false, canCreateNextVersion: false, canViewPrivateAssets: true,
    },
  };
}

function preparePortraitUpload() {
  const asset = {
    assetId: portraitAssetId,
    label: '图片',
    path: 'assets/image-test.webp',
    source: 'draft_private' as const,
    mimeType: 'image/webp' as const,
    width: 768,
    height: 1024,
    byteLength: 12_345,
    previewTarget: {
      kind: 'draft_asset' as const,
      draftId,
      assetId: portraitAssetId,
      contentVersion: 'b'.repeat(64),
    },
  };
  api.uploadAndAttachImage.mockImplementation(async (input) => {
    input.onProgress?.(100);
    return {
      normalized: {},
      attached: {
        draftId,
        assetId: portraitAssetId,
        revision: 2,
        status: 'attached',
      },
    };
  });
  api.getAssets.mockResolvedValue({ draftId, revision: 2, assets: [asset] });
}

function renderWorkspace(options: Readonly<{
  editable?: boolean;
  editor?: WorkshopAuthoringEditorReadModelV1;
  feedback?: readonly ReviewFeedback[];
  initialEntry?: WorkshopAuthoringEntryReadModel | null;
  initialList?: WorkshopAuthoringEntryList;
  onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  scriptEditingEnabled?: boolean;
}> = {}) {
  const initialList = options.initialList ?? entryList();
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <DraftEditorProvider
        draftId={draftId}
        revision={initialList.revision}
        editor={options.editor}
        scriptEditingEnabled={options.scriptEditingEnabled}
      >
        <AuthoringIssuesProvider editor={options.editor ?? editorReadModel(options.feedback)}>
          <EntryWorkspace
            assets={{ draftId, revision: initialList.revision, assets: [] }}
            editable={options.editable ?? true}
            initialEntry={options.initialEntry ?? null}
            initialList={initialList}
          />
          <AutosaveStatus compact />
          {options.onNavigate ? (
            <a href={`/workshop/drafts/${draftId}/basic`} onClick={options.onNavigate}>
              {"Basic info"}</a>
          ) : null}
        </AuthoringIssuesProvider>
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

const entityTypePrefix = new RegExp(
  `^(?:${[t('entryworkspace.worldbook'), t('entryworkspace.character')].map(escapeRegExp).join('|')})`,
  'u',
);

function displayedEntryLabels(): readonly string[] {
  const group = screen.getByRole('region', { name: t('entryworkspace.worldbookAndCharacterOrder') });
  return within(group).getAllByRole('button', { name: entityTypePrefix })
    .map((button) => button.textContent?.replace(entityTypePrefix, '').trim() ?? '');
}

function entrySelectionButton(label: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: new RegExp(`${entityTypePrefix.source}\\s*${escapeRegExp(label)}$`, 'u'),
  });
}

const scriptRowName = (label: string) => new RegExp(
  `^${escapeRegExp(t('entryworkspace.script'))}\\s*${escapeRegExp(label)}$`,
  'u',
);

const nameField = () => screen.getByRole('textbox', { name: t('entryeditor.worldbookName') });
const saveNow = () => screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') });
const moveDown = (label: string) => screen.getByRole('button', {
  name: t('assetstylesworkspace.moveDown', { value1: label }),
});
const savedStatus = () => screen.getByRole('status', { name: t('compactStateCopy.saved') });

async function startSelection(user: ReturnType<typeof userEvent.setup>, labels: readonly string[]) {
  await user.click(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') }));
  for (const label of labels) {
    await user.click(screen.getByRole('checkbox', { name: t('entryordergroup.select', { value1: label }) }));
  }
}

async function confirmBatchDeletion(user: ReturnType<typeof userEvent.setup>, count: number) {
  await user.click(screen.getByRole('button', { name: t('entryworkspace.deleteSelected', { value1: count }) }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', {
    name: t('entryworkspace.deleteEntries', { value1: count }),
  }));
}

function pasteTavernJson(value: unknown) {
  fireEvent.change(screen.getByRole('textbox', { name: t('tavernjsonimportsession.pasteTavernJson') }), {
    target: { value: JSON.stringify(value) },
  });
}

const importedLore = { entries: { 7: { uid: 7, comment: 'Imported lore', content: 'Snow lore' } } };

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  api.getRelationsSection.mockResolvedValue({ draftId, revision: 1, dependencies: {}, conflicts: {} });
  window.history.replaceState({}, '', `/workshop/drafts/${draftId}/entries`);
  api.convertEntry.mockResolvedValue({ revision: 2, changed: true });
  api.disableEntryRecursion.mockResolvedValue({ revision: 2, changed: true });
  api.importEntries.mockResolvedValue({ revision: 2, changed: true });
  api.reorderEntries.mockResolvedValue({ revision: 2, changed: true });
  api.updateEntry.mockResolvedValue({ revision: 2, changed: true });
  api.getEntryList.mockResolvedValue(entryList(2));
  api.getAssets.mockResolvedValue({ draftId, revision: 1, assets: [] });
});

afterEach(() => {
  forgetRememberedState();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'modelContext');
});

describe('EntryWorkspace bulk deletion', () => {
  const selectAll = () => screen.getByRole('checkbox', { name: t('entryworkspace.selectAllCurrentResults') });
  const deleteSelected = (count: number) => screen.getByRole('button', {
    name: t('entryworkspace.deleteSelected', { value1: count }),
  });
  const search = () => screen.getByRole('textbox', { name: t('entryworkspace.searchEntries') });

  it('marks select-all as partial, then selects every visible entry', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);
    expect(selectAll()).toBePartiallyChecked();

    await user.click(selectAll());

    expect(deleteSelected(5)).toBeEnabled();
  });

  it.each([
    ['type filter', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.selectOptions(screen.getByRole('combobox', { name: t('entryworkspace.filterEntryTypes') }), 'regex');
    }, 2],
    ['search', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(search(), 'Regex A');
    }, 1],
  ] as const)('clears the selection on a %s change and selects only the entries it shows', async (_change, narrow, visible) => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, []);
    await user.click(selectAll());

    await narrow(user);
    expect(deleteSelected(0)).toBeDisabled();
    await user.click(selectAll());

    expect(deleteSelected(visible)).toBeEnabled();
  });

  it('clears the selection when the search is cleared', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, []);
    await user.type(search(), 'Regex A');
    await user.click(selectAll());

    await user.clear(search());

    expect(selectAll()).not.toBeChecked();
    expect(deleteSelected(0)).toBeDisabled();
  });

  it('keeps the selection and returns focus when deletion is cancelled', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);
    const remove = deleteSelected(1);
    await user.click(remove);

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmDialogCancel }));

    await waitFor(() => expect(remove).toHaveFocus());
    expect(screen.getByRole('checkbox', { name: t('entryordergroup.select', { value1: 'A' }) })).toBeChecked();
    expect(api.deleteEntries).not.toHaveBeenCalled();
  });

  it('returns focus to Select and restores reordering on exit', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);

    await user.click(screen.getByRole('button', { name: t('entryworkspace.exitBulkSelection') }));

    await waitFor(() => expect(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') })).toHaveFocus());
    expect(moveDown('A')).toBeEnabled();
  });

  describe('with a pending entry edit and reorder', () => {
    beforeEach(() => {
      const remaining = initialEntries.filter(({ entryId }) => entryId !== entryA && entryId !== regexA);
      api.getEntryList.mockResolvedValue(entryList(4, remaining));
      api.updateEntry.mockResolvedValue({ revision: 2, changed: true });
      api.reorderEntries.mockResolvedValue({ revision: 3, changed: true });
      api.deleteEntries.mockResolvedValue({ revision: 4, changed: true });
    });

    function renderEditedWorkspace() {
      renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
      fireEvent.change(nameField(), { target: { value: 'Changed A' } });
      fireEvent.click(moveDown('A'));
    }

    it('closes the open entry when selection starts', async () => {
      const user = userEvent.setup();
      renderEditedWorkspace();

      await user.click(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') }));

      expect(screen.queryByRole('textbox', { name: t('entryeditor.worldbookName') })).not.toBeInTheDocument();
      expect(new URL(window.location.href).searchParams.has('entry')).toBe(false);
    });

    it('deletes the selected entries once, after the pending edit and order are saved', async () => {
      const user = userEvent.setup();
      renderEditedWorkspace();
      await startSelection(user, ['A', 'Regex A']);

      await confirmBatchDeletion(user, 2);

      await waitFor(() => expect(screen.getByRole('status', { name: t('entryworkspace.entryActionResults') }))
        .toHaveTextContent(t('entryworkspace.deletedEntries', { value1: 2 })));
      expect(api.deleteEntries).toHaveBeenCalledExactlyOnceWith({ draftId, expectedRevision: 3, entryIds: [entryA, regexA] });
    });

    it('removes the deleted entries from the list and returns focus to Select', async () => {
      const user = userEvent.setup();
      renderEditedWorkspace();
      await startSelection(user, ['A', 'Regex A']);

      await confirmBatchDeletion(user, 2);

      await waitFor(() => expect(displayedEntryLabels()).toEqual(['B', 'C']));
      await waitFor(() => expect(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') })).toHaveFocus());
    });
  });

  it('locks collection controls until the mutation and reload finish', async () => {
    const user = userEvent.setup();
    const response = deferred<{ revision: number; changed: boolean }>();
    api.deleteEntries.mockReturnValue(response.promise);
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: t('entryworkspace.deleteEntries', { value1: 1 }) })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: t('entryworkspace.searchEntries'), hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('entryworkspace.exitBulkSelection'), hidden: true })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => response.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('retains selection and displays a failed deletion before allowing retry', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValueOnce(new Error('删除服务暂时不可用'));
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert', { name: t('entryworkspace.entryActions') }))
      .toHaveTextContent(t('entryworkspace.theSelectedEntriesCouldNotBeDeleted'));
    expect(screen.getByRole('checkbox', { name: t('entryordergroup.select', { value1: 'A' }) })).toBeChecked();
    expect(deleteSelected(1)).toBeEnabled();
  });

  it('reports a committed deletion whose reload fails and blocks further writes', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockRejectedValue(new Error('列表不可用'));
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.getByRole('alert', { name: t('entryworkspace.entryActionResults') }))
      .toHaveTextContent(t('entryworkspace.deletionCompletedButTheEntryListCouldNotBe')));
    expect(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: t('entryworkspace.newEntryName') })).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('does not offer deletion for read-only drafts', () => {
    renderWorkspace({ editable: false });
    expect(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') })).toBeDisabled();
  });

  it('keeps the current editor open if its pending changes cannot be saved', async () => {
    const user = userEvent.setup();
    api.updateEntry.mockRejectedValue(new Error('Save unavailable'));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.change(nameField(), { target: { value: '未保存内容' } });
    await user.click(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') }));
    expect(nameField()).toHaveValue('未保存内容');
    expect(screen.queryByRole('checkbox', { name: t('entryworkspace.selectAllCurrentResults') })).not.toBeInTheDocument();
    expect(api.deleteEntries).not.toHaveBeenCalled();
  });

  it('requires a reload after a revision conflict without retrying the deletion', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValue(new DraftRevisionConflictError());
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: t('entryordergroup.select', { value1: 'A' }) })).toBeChecked();
    expect(deleteSelected(1)).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('returns to an accessible empty list after deleting the final entries', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(entryList(2, []));
    renderWorkspace();
    await startSelection(user, []);
    await user.click(selectAll());
    await confirmBatchDeletion(user, 5);
    await screen.findByText(t('entryworkspace.noMatchingEntries'));
    expect(screen.getByRole('button', { name: t('entryworkspace.bulkSelection') })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('complementary')).toHaveFocus());
    expect(screen.getByRole('textbox', { name: t('entryworkspace.newEntryName') })).toBeEnabled();
  });
});

describe('EntryWorkspace character dependency notice', () => {
  const dependencyLink = () => screen.queryByRole('link', { name: t('characterdependencynotice.setCharacterPoolDependency') });

  it('links to relations only after confirming the dependency is missing', async () => {
    const response = deferred<WorkshopAuthoringEditorRelationsV1>();
    api.getRelationsSection.mockReturnValue(response.promise);
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    expect(dependencyLink()).not.toBeInTheDocument();

    await act(async () => response.resolve({ draftId, revision: 1, dependencies: {}, conflicts: {} }));

    expect(await screen.findByRole('link', { name: t('characterdependencynotice.setCharacterPoolDependency') }))
      .toHaveAttribute('href', `/workshop/drafts/${draftId}/relations`);
  });

  it('withdraws the dependency advice once the character is disabled', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    await screen.findByRole('link', { name: t('characterdependencynotice.setCharacterPoolDependency') });

    await user.click(screen.getByRole('switch', { name: t('worldbookfields.enableEntry') }));

    expect(dependencyLink()).not.toBeInTheDocument();
  });

  it('keeps pool choices independent when the parent entry is toggled', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    const rankings = screen.getByRole('switch', { name: t('worldbookfields.beautyRankings') });
    const encounters = screen.getByRole('switch', { name: t('worldbookfields.automaticEncounters') });
    const enabled = screen.getByRole('switch', { name: t('worldbookfields.enableEntry') });
    expect(rankings).toBeChecked();
    expect(encounters).toBeChecked();
    await user.click(rankings);
    await user.click(enabled);
    expect(encounters).toBeDisabled();
    await user.click(enabled);
    expect(rankings).not.toBeChecked();
    expect(encounters).toBeChecked();
    await user.click(encounters);
    expect(dependencyLink()).not.toBeInTheDocument();
  });

  it('does not apply editable-draft dependency advice to a read-only character', () => {
    renderWorkspace({ editable: false, initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    expect(dependencyLink()).not.toBeInTheDocument();
  });
});

describe('EntryWorkspace entry fields', () => {
  it('keeps character naming guidance inside the accessible help hint', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });

    const help = screen.getByRole('button', { name: tUi('viewHelpFor', { label: t('entryeditor.characterName') }) });
    act(() => {
      help.focus();
    });
    expect(await screen.findByRole('tooltip'))
      .toHaveTextContent(t('entryeditor.enterTheCharacterNameDirectlyWithoutColonsOrOr'));
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(help).toHaveFocus();
  });

  it('returns from content preview and focuses source when its issue is selected', async () => {
    renderWorkspace({
      feedback: [{ entryId: entryA, pointer: '/content/worldbook/content', message: '正文资源引用无效' }],
      initialEntry: entryReadModel(entryA, 'A', 1),
    });
    const views = screen.getByRole('group', { name: t('worldbookfields.injectedContentView') });
    fireEvent.click(within(views).getByRole('button', { name: markdownPreviewView }));
    await screen.findByLabelText(t('worldbookfields.injectedContentMarkdownPreview'));

    fireEvent.click(screen.getByRole('button', { name: '正文资源引用无效' }));

    const source = await screen.findByLabelText(t('worldbookfields.injectedContent'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(views).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps real keyboard input and validates the field after blur', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.type(nameField(), ' ');

    expect(nameField()).toHaveValue('A ');
    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();

    await user.tab();

    expect(within(editor).getByRole('status')).toBeInTheDocument();
  });

  it.each([
    ['worldbook', 'entryeditor.worldbookName', () => entryReadModel(entryA, 'A', 1)],
    ['character', 'entryeditor.characterName', () => characterEntryReadModel(entryB, 'B', 1)],
  ] as const)('leaves an unchanged %s name saved after blur', async (_kind, label, fixture) => {
    vi.useFakeTimers();
    renderWorkspace({ initialEntry: fixture() });

    const name = screen.getByRole('textbox', { name: t(label) });
    fireEvent.focus(name);
    fireEvent.blur(name);

    expect(screen.queryByRole('button', { name: t('autosavestatus.saveChangesNow') })).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(api.updateEntry).not.toHaveBeenCalled();
  });

  it('keeps unsaved selected content while searching and filtering the entry browser', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    await user.type(nameField(), ' edited');

    const search = screen.getByRole('textbox', { name: t('entryworkspace.searchEntries') });
    await user.type(search, 'Regex A');
    expect(search).toHaveFocus();
    await user.selectOptions(screen.getByRole('combobox', { name: t('entryworkspace.filterEntryTypes') }), 'regex');
    expect(nameField()).toHaveValue('A edited');
    expect(screen.getByRole('article', { name: 'A edited' })).toBeInTheDocument();

    await user.click(saveNow());
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entryId: entryA,
      entry: expect.objectContaining({ content: expect.objectContaining({ displayName: 'A edited' }) }),
    })));
  });

  it('updates the selected row issue indicator when the current entry changes', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });

    const row = within(screen.getByRole('region', { name: t('entryworkspace.worldbookAndCharacterOrder') }))
      .getByRole('button', { name: entityTypePrefix, pressed: true });
    const issueCount = t('entryissuecount.pendingIssues', { value1: 1 });
    expect(within(row).getByRole('img', { name: issueCount })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t('entryeditor.disableRecursion') }));

    expect(within(row).queryByRole('img', { name: issueCount })).not.toBeInTheDocument();
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows current entry JSON only while the read-only data view is open', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const summary = screen.getByText(t('entryeditor.viewEntryDataReadOnly'));
    expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument();

    await user.click(summary);
    expect(await screen.findByText(/"displayName": "A"/u)).toBeInTheDocument();
    await user.click(summary);

    await waitFor(() => expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument());
  });

  it('shows unsaved edits in the read-only data view', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    await user.type(nameField(), ' edited');
    await user.click(screen.getByText(t('entryeditor.viewEntryDataReadOnly')));

    expect(await screen.findByText(/"displayName": "A edited"/u)).toBeInTheDocument();
  });

  it('warns about recursive activation and focuses the setting from the warning', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });
    const warning = presentFindingCode(ENTRY_RECURSION_ACTIVATION_FINDING_CODE, 'en');

    const notice = within(screen.getByRole('article', { name: 'A' })).getByRole('status');
    await user.click(within(notice).getByRole('button', { name: warning }));

    expect(screen.getByRole('checkbox', { name: t('worldbookfields.stopScanningAfterActivation') })).toHaveFocus();
  });

  it('disables recursion for the current entry from the warning action', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursion') }));

    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: t('worldbookfields.stopScanningAfterActivation') })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: t('worldbookfields.doNotScanThisEntrySContent') })).toBeChecked();

    await user.click(saveNow());
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          worldbook: expect.objectContaining({
            extensions: expect.objectContaining({
              exclude_recursion: true,
              prevent_recursion: true,
            }),
          }),
        }),
      }),
    })));
  });

  it('disables recursion for every entry and refreshes the open entry', async () => {
    const user = userEvent.setup();
    const model = recursiveEntryReadModel();
    const closedModel = structuredClone(model);
    if (closedModel.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    closedModel.entry.content.worldbook.extensions.prevent_recursion = true;
    closedModel.revision = 3;
    api.getEntry.mockResolvedValue(closedModel);
    api.disableEntryRecursion.mockResolvedValue({ revision: 3, changed: true });
    renderWorkspace({ initialEntry: model });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursionForAllEntries') }));

    await waitFor(() => expect(api.disableEntryRecursion).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
    }));
    await waitFor(() => expect(within(editor).queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: t('worldbookfields.stopScanningAfterActivation') })).toBeChecked();
  });

  it('saves both the disabled recursion and text typed while it was being disabled for every entry', async () => {
    const user = userEvent.setup();
    const model = recursiveEntryReadModel();
    const closedModel = structuredClone(model);
    if (closedModel.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    closedModel.entry.content.worldbook.extensions.exclude_recursion = true;
    closedModel.entry.content.worldbook.extensions.prevent_recursion = true;
    closedModel.revision = 3;
    const bulkWrite = deferred<{ revision: number; changed: boolean }>();
    api.disableEntryRecursion.mockReturnValueOnce(bulkWrite.promise);
    api.getEntry.mockResolvedValue(closedModel);
    api.updateEntry.mockResolvedValue({ revision: 4, changed: true });
    renderWorkspace({ initialEntry: model });
    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursionForAllEntries') }));
    await user.type(nameField(), ' edited');

    await act(async () => bulkWrite.resolve({ revision: 3, changed: true }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: t('worldbookfields.stopScanningAfterActivation') })).toBeChecked());
    await user.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      expectedRevision: 3,
      entry: expect.objectContaining({
        content: expect.objectContaining({
          displayName: 'A edited',
          worldbook: expect.objectContaining({
            extensions: expect.objectContaining({ exclude_recursion: true, prevent_recursion: true }),
          }),
        }),
      }),
    })));
  });

  describe('character names', () => {
    const invalidNameIssue = () => presentFindingCode('character_name_contains_forbidden_character', 'en');
    const characterName = () => screen.getByRole('textbox', { name: t('entryeditor.characterName') });

    async function enterName(user: ReturnType<typeof userEvent.setup>, value: string) {
      await user.clear(characterName());
      await user.type(characterName(), value);
      await user.tab();
    }

    it('focuses the name from its invalid-name issue', async () => {
      const user = userEvent.setup();
      renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
      await enterName(user, '雪_夜');

      await user.click(screen.getByRole('button', { name: invalidNameIssue() }));

      expect(characterName()).toHaveFocus();
      expect(characterName()).toHaveValue('雪_夜');
    });

    it('clears the invalid-name issue once the name is corrected', async () => {
      const user = userEvent.setup();
      renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
      await enterName(user, '雪_夜');

      await enterName(user, '艾琳·夜风');

      expect(screen.queryByRole('button', { name: invalidNameIssue() })).not.toBeInTheDocument();
      expect(characterName()).toHaveValue('艾琳·夜风');
    });

    function renderKeyedCharacter() {
      const model = characterEntryReadModel(entryB, '雪', 1);
      if (model.entry.type !== 'character') throw new Error('Expected character fixture');
      model.entry.content.worldbook.keys = ['雪', '艾', '别名'];
      model.entry.content.worldbook.secondary_keys = ['冬季'];
      renderWorkspace({ initialEntry: model });
    }

    it('keeps an unrelated keyword that a partially typed name matches', async () => {
      const user = userEvent.setup();
      renderKeyedCharacter();
      await user.clear(characterName());

      await user.type(characterName(), '艾琳');

      expect(screen.getByRole('button', { name: keywordDeleteName('艾') })).toBeInTheDocument();
    });

    it('adds the completed name to the primary keywords once', async () => {
      const user = userEvent.setup();
      renderKeyedCharacter();

      await enterName(user, '艾琳');

      expect(screen.getByRole('button', { name: keywordDeleteName('雪') })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: keywordDeleteName('艾') })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: keywordDeleteName('艾琳') })).toHaveLength(1);
    });

    it('saves the completed name as an added primary keyword', async () => {
      const user = userEvent.setup();
      renderKeyedCharacter();
      await enterName(user, '艾琳');

      await user.click(saveNow());

      await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
        entry: expect.objectContaining({
          content: expect.objectContaining({
            displayName: '艾琳',
            worldbook: expect.objectContaining({ keys: ['雪', '艾', '别名', '艾琳'], secondary_keys: ['冬季'] }),
          }),
        }),
      })));
    });

    it('lets the author remove the defaulted name keyword', async () => {
      const user = userEvent.setup();
      renderKeyedCharacter();
      await enterName(user, '艾琳');

      // It is a default, not a locked keyword or a new save-time invariant.
      await user.click(screen.getByRole('button', { name: keywordDeleteName('艾琳') }));

      expect(screen.queryByRole('button', { name: keywordDeleteName('艾琳') })).not.toBeInTheDocument();
    });

    it('adds a missing name after editing a legacy character without writing on open', async () => {
      const model = characterEntryReadModel(entryB, '雪', 1);
      if (model.entry.type !== 'character') throw new Error('Expected character fixture');
      model.entry.content.worldbook.keys = ['冬季'];
      const user = userEvent.setup();
      renderWorkspace({ initialEntry: model });
      expect(screen.queryByRole('button', { name: t('autosavestatus.saveChangesNow') })).not.toBeInTheDocument();

      await user.click(characterName());
      await user.tab();

      expect(screen.getByRole('button', { name: keywordDeleteName('雪') })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: keywordDeleteName('冬季') })).toBeInTheDocument();
    });
  });

  it('does not create name keys when renaming a normal worldbook', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    await user.clear(nameField());
    await user.type(nameField(), '普通世界书');
    await user.tab();
    const anyKeywordDelete = new RegExp(`^${escapeRegExp(keywordDeleteName(''))}`, 'u');
    expect(screen.queryByRole('button', { name: anyKeywordDelete })).not.toBeInTheDocument();
  });

  it.each([
    ['character to a worldbook', 'entryeditor.convertToWorldbook', entryB, 'worldbook', () => characterEntryReadModel(entryB, 'B', 1)],
    ['worldbook to a character', 'entryeditor.convertToCharacter', entryA, 'character', () => entryReadModel(entryA, 'A', 1)],
  ] as const)('converts a %s through the discriminant-only command', async (_change, action, entryId, targetType, fixture) => {
    renderWorkspace({ initialEntry: fixture() });

    fireEvent.click(screen.getByRole('button', { name: t(action) }));

    await waitFor(() => expect(api.convertEntry).toHaveBeenCalledWith({
      draftId,
      entryId,
      expectedRevision: 1,
      targetType,
    }));
  });

  it('moves focus between the master list and loaded detail', async () => {
    api.getEntry.mockResolvedValue(entryReadModel(entryB, 'B', 1));
    renderWorkspace();

    const entryButton = entrySelectionButton('B');
    fireEvent.click(entryButton);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'B' })).toHaveFocus();
    });
    expect(entryButton).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: t('back') }));
    await waitFor(() => expect(entryButton).toHaveFocus());
    expect(entryButton).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('EntryWorkspace entry images', () => {
  const fixtures = [
    ['worldbook', () => entryReadModel(entryA, 'A', 1)],
    ['character', () => characterEntryReadModel(entryB, 'B', 1)],
  ] as const;
  const theme = () => screen.getByRole('textbox', { name: t('entryimageseditor.theme') });
  const addImage = () => screen.getByRole('button', { name: t('entryimageseditor.addEntryImage') });
  const imageCard = (position: number) => screen.getByRole('button', {
    name: t('entryimageseditor.entryImage', { value1: position }),
  });

  async function addEmptyImage(user: ReturnType<typeof userEvent.setup>) {
    await user.click(addImage());
    await user.click(await screen.findByRole('option', { name: t('entryimagepicker.noImage') }));
  }

  it.each(fixtures)('adds an empty %s image with the default theme', async (_kind, fixture) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: fixture() });

    await addEmptyImage(user);

    expect(imageCard(1)).toBeInTheDocument();
    expect(theme()).toHaveValue('default');
  });

  it.each(fixtures)('saves the edited image theme, tags, and comment of a %s entry', async (_kind, fixture) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: fixture() });
    await addEmptyImage(user);

    await user.clear(theme());
    await user.type(theme(), 'night');
    await user.type(screen.getByRole('textbox', { name: t('entryimageseditor.noteOptional') }), 'Night scene');
    await user.type(screen.getByRole('textbox', { name: t('entryimageseditor.tags') }), 'snow');
    await user.keyboard('{Enter}');
    await user.click(saveNow());

    expect(screen.getByRole('textbox', { name: t('entryimageseditor.tags') })).toHaveValue('');
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      draftId,
      entryId: fixture().entryId,
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [{
            assetId: null,
            theme: 'night',
            tags: ['snow'],
            comment: 'Night scene',
          }],
        }),
      }),
    })));
  });

  it('uploads and selects an entity image without the secure-context randomUUID API', async () => {
    vi.stubGlobal('crypto', {
      getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto),
    });
    preparePortraitUpload();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    fireEvent.click(addImage());
    const dropZone = screen.getByRole('button', { name: t('entryimagequickupload.selectEntryImage') });
    const upload = screen.getByRole('button', { name: tAuthoring('imagequickupload.upload') });
    expect(upload).toBeDisabled();

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });
    expect(screen.getByText('portrait.png')).toBeInTheDocument();
    fireEvent.click(upload);

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith({
      file,
      draftId,
      expectedRevision: 1,
      operation: {
        kind: 'create',
        label: t('entryimageseditor.entryImages'),
        path: expect.stringMatching(/^assets\/image-[0-9a-f-]+\.webp$/u),
      },
      onProgress: expect.any(Function),
    }));
    await waitFor(() => expect(screen.queryByRole('button', { name: t('entryimagequickupload.selectEntryImage') }))
      .not.toBeInTheDocument());
    expect(imageCard(1)).toBeInTheDocument();
  });

  it('immediately saves the first image dropped on an empty entry', async () => {
    preparePortraitUpload();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(addImage(), { dataTransfer: { files: [file] } });

    expect(await screen.findByRole('button', { name: t('entryimageseditor.entryImage', { value1: 1 }) })).toBeInTheDocument();
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryB,
      expectedRevision: 2,
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [{ assetId: portraitAssetId, theme: 'default', tags: [] }],
        }),
      }),
    }));
  });

  it('keeps the first dropped image visible when its immediate entry save fails', async () => {
    preparePortraitUpload();
    api.updateEntry.mockRejectedValueOnce(new Error('entry save unavailable'));
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(addImage(), { dataTransfer: { files: [file] } });

    expect(await screen.findByRole('button', { name: t('entryimageseditor.entryImage', { value1: 1 }) })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: t('stateCopy.saveFailedClickToRetry') }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).not.toBeInTheDocument();
  });

  it('saves a moved image order', async () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.moveImageDown', { value1: 1 }) }));
    fireEvent.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [
            expect.objectContaining({ theme: 'night', comment: 'Night scene' }),
            expect.objectContaining({ theme: 'day', comment: 'Day scene' }),
          ],
        }),
      }),
    })));
  });

  it('saves an image deletion', async () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.deleteImage', { value1: 1 }) }));
    fireEvent.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [expect.objectContaining({ theme: 'night', comment: 'Night scene' })],
        }),
      }),
    })));
  });

  it('keeps the image that takes a deleted image’s place when the deleted image’s dropped upload finishes', async () => {
    preparePortraitUpload();
    const upload = deferred<unknown>();
    api.uploadAndAttachImage.mockReturnValueOnce(upload.promise);
    renderWorkspace({ initialEntry: entryWithImages() });
    fireEvent.drop(imageCard(1), {
      dataTransfer: { files: [new File(['portrait'], 'portrait.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.deleteImage', { value1: 1 }) }));

    await act(async () => upload.resolve({
      normalized: {},
      attached: { draftId, assetId: portraitAssetId, revision: 2, status: 'attached' },
    }));
    await waitFor(() => expect(api.getAssets).toHaveBeenCalled());
    fireEvent.click(saveNow());

    await waitFor(() => expect(savedStatus()).toBeInTheDocument());
    expect(api.updateEntry).toHaveBeenLastCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [{ assetId: null, theme: 'night', tags: ['dark'], comment: 'Night scene' }],
        }),
      }),
    }));
  });

  it('shows only the current image card, starting at the first', () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    expect(theme()).toHaveValue('day');
    expect(screen.getByRole('button', { name: t('entryimageseditor.image', { value1: 1 }) }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: t('entryimageseditor.previousImage') })).toBeDisabled();
  });

  it('pages between images with the thumbnail strip and the arrows', () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.image', { value1: 2 }) }));
    expect(theme()).toHaveValue('night');
    expect(screen.getByRole('button', { name: t('entryimageseditor.nextImage') })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.previousImage') }));
    expect(theme()).toHaveValue('day');
    fireEvent.click(screen.getByRole('button', { name: t('entryimageseditor.nextImage') }));
    expect(theme()).toHaveValue('night');
  });
});

describe('EntryWorkspace ordering coordination', () => {
  const expectedMoveAOrder = {
    draftId,
    expectedRevision: 1,
    worldbookOrder: [entryB, entryA, entryC],
    regexOrder: [regexA, regexB],
    scriptOrder: [],
  };

  it('flushes a newly reordered list before replaying an immediate section navigation', async () => {
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });
    renderWorkspace({ onNavigate });

    fireEvent.click(moveDown('A'));
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);

    fireEvent.click(screen.getByRole('link', { name: 'Basic info' }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledWith(expectedMoveAOrder));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(savedStatus()).toBeInTheDocument();
  });

  it('coalesces consecutive worldbook and Regex moves into one latest-value save', async () => {
    vi.useFakeTimers();
    renderWorkspace();

    fireEvent.click(moveDown('A'));
    fireEvent.click(moveDown('A'));
    fireEvent.click(moveDown('Regex A'));

    expect(api.reorderEntries).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(api.reorderEntries).toHaveBeenCalledExactlyOnceWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryC, entryA],
      regexOrder: [regexB, regexA],
      scriptOrder: [],
    });
  });

  it('keeps the draft editable when its own reorder save overtakes an entry read', async () => {
    const user = userEvent.setup();
    const staleRead = deferred<WorkshopAuthoringEntryReadModel>();
    api.getEntry
      .mockReturnValueOnce(staleRead.promise)
      .mockResolvedValueOnce(entryReadModel(entryC, 'C', 2));
    api.updateEntry.mockResolvedValue({ revision: 3, changed: true });
    renderWorkspace();
    await user.click(moveDown('A'));
    await user.click(entrySelectionButton('C'));
    await user.click(saveNow());
    await waitFor(() => expect(savedStatus()).toBeInTheDocument());

    await act(async () => staleRead.resolve(entryReadModel(entryC, 'C', 1)));
    await user.type(await screen.findByRole('textbox', { name: t('entryeditor.worldbookName') }), ' edited');
    await user.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entryId: entryC,
      expectedRevision: 2,
    })));
  });

  describe('after an ordering revision conflict', () => {
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });

    async function renderConflicted() {
      api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError('草稿版本冲突'));
      onNavigate.mockClear();
      renderWorkspace({ onNavigate });
      fireEvent.click(moveDown('A'));
      fireEvent.click(screen.getByRole('link', { name: 'Basic info' }));
      await screen.findByRole('alert', { name: t('autosavestatus.versionConflict') });
    }

    it('keeps the local order and blocks the navigation', async () => {
      await renderConflicted();

      expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);
      expect(api.reorderEntries).toHaveBeenCalledTimes(1);
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it('keeps later moves local instead of saving them', async () => {
      await renderConflicted();

      fireEvent.click(moveDown('A'));

      expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'C', 'A']);
      expect(api.reorderEntries).toHaveBeenCalledTimes(1);
    });
  });

  it('flushes ordering before create and opens the created entry from the reloaded list', async () => {
    api.createEntry.mockResolvedValue({
      revision: 3,
      changed: true,
      entryId: newEntryId,
    });
    api.getEntryList.mockResolvedValue(entryList(3, [
      initialEntries[1]!,
      initialEntries[0]!,
      initialEntries[2]!,
      { entryId: newEntryId, type: 'worldbook', localId: 3, label: 'New', order: 3 },
      initialEntries[3]!,
      initialEntries[4]!,
    ]));
    api.getEntry.mockResolvedValue(entryReadModel(newEntryId, 'New', 3));
    renderWorkspace();

    fireEvent.click(moveDown('A'));
    fireEvent.change(screen.getByRole('textbox', { name: t('entryworkspace.newEntryName') }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('entryworkspace.create') }));

    await waitFor(() => expect(api.createEntry).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 2,
      type: 'worldbook',
      label: 'New',
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith(expectedMoveAOrder);
    expect(await screen.findByRole('article', { name: 'New' })).toBeInTheDocument();
    expect(displayedEntryLabels()).toEqual(['B', 'A', 'C', 'New']);
  });

  it('flushes ordering before a replace import and unloads the replaced selection', async () => {
    api.importEntries.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, [{
      entryId: newEntryId,
      type: 'worldbook',
      localId: 7,
      label: 'Imported lore',
      order: 0,
    }]));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(moveDown('A'));
    fireEvent.click(screen.getByRole('button', { name: t('entryworkspace.importTavernJson') }));
    pasteTavernJson(importedLore);
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.replace') }));
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') }));
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.continueReplacement') }));
    fireEvent.click(within(screen.getByRole('dialog', { name: t('replaceExistingEntries2') }))
      .getByRole('button', { name: t('tavernjsonimportsession.confirmReplacement') }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 2,
      mode: 'replace',
      entries: [expect.objectContaining({
        type: 'worldbook',
        sourceId: 7,
      })],
      resourceAttachments: [],
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith(expectedMoveAOrder);
    await waitFor(() => expect(screen.queryByRole('article', { name: 'A' }))
      .not.toBeInTheDocument());
    expect(screen.getByRole('status', { name: t('entryworkspace.importResults') }))
      .toHaveTextContent(t('entryworkspace.replacedAndImportedEntries', { value1: 1 }));
  });

  it('shows a later ordering failure instead of an earlier successful import', async () => {
    const user = userEvent.setup();
    api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError());
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: t('entryworkspace.importTavernJson') }));
    pasteTavernJson(importedLore);
    await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') }));
    await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.appendEntries', { value1: 1 }) }));
    const appended = t('entryworkspace.appendedImportedEntries', { value1: 1 });
    expect(await screen.findByRole('status', { name: t('entryworkspace.importResults') })).toHaveTextContent(appended);

    await user.click(moveDown('A'));
    await user.click(saveNow());

    const conflict = tAuthoring('presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe');
    const workspace = screen.getByRole('region', { name: t('entryworkspace.contentEntries') });
    const error = await within(workspace).findByRole('alert');
    expect(error).toHaveTextContent(conflict);
    expect(error).not.toHaveTextContent(appended);
    await user.click(within(workspace).getByRole('button', {
      name: tUi('viewFeedback', { label: t('entryworkspace.entryActions'), tone: tUi('error') }),
    }));
    expect(screen.getByRole('dialog')).toHaveTextContent(conflict);
  });

  it('reports a committed import separately when its authoritative list refresh fails', async () => {
    api.getEntryList.mockRejectedValue(new Error('Couldn’t load'));
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: t('entryworkspace.importTavernJson') }));
    pasteTavernJson(importedLore);
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') }));
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.appendEntries', { value1: 1 }) }));

    await waitFor(() => expect(screen.getByRole('alert', { name: t('entryworkspace.importResults') }))
      .toHaveTextContent(t('entryworkspace.theImportWasSubmittedButTheEntryListCould')));
    expect(api.importEntries).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert', { name: t('compactStateCopy.reloadRequired') })).toBeInTheDocument();
    expect(entrySelectionButton('A')).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: t('entryworkspace.importTavernJson') })).not.toBeInTheDocument();
  });

  it('freezes click ordering while create reloads the structurally changed collection', async () => {
    vi.useFakeTimers();
    const createResult = deferred<{
      revision: number;
      changed: boolean;
      entryId: string;
    }>();
    api.createEntry.mockReturnValue(createResult.promise);
    api.getEntryList.mockResolvedValue(entryList(2, [
      ...initialEntries.slice(0, 3),
      { entryId: newEntryId, type: 'worldbook', localId: 3, label: 'New', order: 3 },
      ...initialEntries.slice(3),
    ]));
    api.getEntry.mockResolvedValue(entryReadModel(newEntryId, 'New', 2));
    renderWorkspace();

    fireEvent.change(screen.getByRole('textbox', { name: t('entryworkspace.newEntryName') }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('entryworkspace.create') }));
    await act(async () => {
      await Promise.resolve();
    });

    const moveButton = moveDown('A');
    expect(moveButton).toBeDisabled();
    fireEvent.click(moveButton);
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['A', 'B', 'C']);

    await act(async () => {
      createResult.resolve({ revision: 2, changed: true, entryId: newEntryId });
      await createResult.promise;
      await Promise.resolve();
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(displayedEntryLabels().slice(0, 4)).toEqual([
      'A',
      'B',
      'C',
      'New',
    ]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(api.reorderEntries).not.toHaveBeenCalled();
  });

  it('flushes ordering before delete and focuses the next entry of the reloaded list', async () => {
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, [
      initialEntries[1]!,
      initialEntries[2]!,
      initialEntries[3]!,
      initialEntries[4]!,
    ]));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(moveDown('A'));
    fireEvent.click(screen.getByRole('button', { name: t('entryeditor.deleteEntry') }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: t('entryeditor.deleteEntry'),
    }));

    await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryA,
      expectedRevision: 2,
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith(expectedMoveAOrder);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('deleteEntry2') })).not.toBeInTheDocument());
    // A was moved between B and C before deletion, so focus advances to C.
    await waitFor(() => expect(entrySelectionButton('C')).toHaveFocus());
  });

  it('uses the current filtered list for focus after WebMCP removes the selected entry', async () => {
    const tools = new Map<string, WebMcpTool>();
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: {
        async registerTool(tool: WebMcpTool, { signal }: WebMcpRegisterToolOptions) {
          tools.set(tool.name, tool);
          signal.addEventListener('abort', () => {
            if (tools.get(tool.name) === tool) tools.delete(tool.name);
          }, { once: true });
        },
      },
    });
    api.deleteEntry.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(entryList(2, initialEntries.filter(({ entryId }) => entryId !== entryA)));
    renderWorkspace({
      initialEntry: entryReadModel(entryA, 'A', 1),
      editor: editorReadModel(),
    });
    fireEvent.change(screen.getByRole('textbox', { name: t('entryworkspace.searchEntries') }), { target: { value: 'C' } });
    await waitFor(() => expect(tools.has('daoyuan.workshop.manage_entries')).toBe(true));
    await act(async () => {
      await expect(tools.get('daoyuan.workshop.manage_entries')!.execute({
        action: 'delete', expectedRevision: 1, entryId: entryA,
      }, { signal: new AbortController().signal })).resolves.toMatchObject({ ok: true });
    });

    expect(screen.queryByRole('article', { name: 'A' })).not.toBeInTheDocument();
    await waitFor(() => expect(entrySelectionButton('C')).toHaveFocus());
  });

  it('freezes drag ordering while delete reloads the structurally changed collection', async () => {
    vi.useFakeTimers();
    const deleteResult = deferred<{ revision: number; changed: boolean }>();
    api.deleteEntry.mockReturnValue(deleteResult.promise);
    api.getEntryList.mockResolvedValue(entryList(2, [
      initialEntries[1]!,
      initialEntries[2]!,
      initialEntries[3]!,
      initialEntries[4]!,
    ]));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(screen.getByRole('button', { name: t('entryeditor.deleteEntry') }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: t('entryeditor.deleteEntry'),
    }));
    await waitForWithFakeTimers(() => expect(api.deleteEntry).toHaveBeenCalledTimes(1));

    const dragHandle = screen.getByRole('button', {
      name: t('assetstylesworkspace.dragToReorder', { value1: 'A' }),
      hidden: true,
    });
    expect(dragHandle).toBeDisabled();
    fireEvent.keyDown(dragHandle, { code: 'Space', key: ' ' });
    fireEvent.keyDown(dragHandle, { code: 'ArrowDown', key: 'ArrowDown' });
    fireEvent.keyDown(dragHandle, { code: 'Space', key: ' ' });
    fireEvent.pointerDown(dragHandle, { clientX: 1, clientY: 1, pointerId: 1 });
    fireEvent.pointerMove(dragHandle, { clientX: 1, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(dragHandle, { clientX: 1, clientY: 20, pointerId: 1 });
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['A', 'B', 'C']);

    await act(async () => {
      deleteResult.resolve({ revision: 2, changed: true });
      await deleteResult.promise;
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitForWithFakeTimers(() => {
      expect(displayedEntryLabels().slice(0, 2)).toEqual(['B', 'C']);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(api.reorderEntries).not.toHaveBeenCalled();
  });
});

function SaveEntryButton() {
  const coordinator = useDraftCoordinator();
  return <button type="button" onClick={() => void coordinator.flush(`entry:${entryB}`)}>保存角色</button>;
}

function renderSingleCharacter(editable = true) {
  const initial = characterEntryReadModel(entryB, '小雪', 1);
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <AuthoringIssuesProvider editor={editorReadModel()}>
          <EntryEditor
            assets={[]}
            editable={editable}
            focusPointer={null}
            initial={initial}
            onUploadImage={async () => portraitAssetId}
            textPosition={null}
            variant="single_character"
          />
          <SaveEntryButton />
        </AuthoringIssuesProvider>
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

describe('EntryEditor single character', () => {
  const characterName = () => screen.getByRole('textbox', { name: t('entryeditor.characterName') });
  const primaryKeywords = () => screen.getByRole('textbox', { name: t('worldbookfields.primaryKeywords') });
  const content = () => screen.getByRole('textbox', { name: t('worldbookfields.injectedContent') });
  const addImage = () => screen.getByRole('button', { name: t('entryimageseditor.addEntryImage') });

  it('saves character details and encounter eligibility through the quick editor', async () => {
    const user = userEvent.setup();
    renderSingleCharacter();

    await user.clear(characterName());
    await user.type(characterName(), '白露');
    await user.tab();
    expect(screen.getByRole('button', { name: keywordDeleteName('白露') })).toBeInTheDocument();
    await user.type(primaryKeywords(), '旅人{Enter}');
    await user.click(content());
    await user.paste('她是一位远行的旅人。');
    await user.click(screen.getByRole('switch', { name: t('worldbookfields.automaticEncounters') }));
    await user.click(screen.getByRole('button', { name: '保存角色' }));

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      draftId,
      entryId: entryB,
      entry: expect.objectContaining({
        type: 'character',
        content: expect.objectContaining({
          displayName: '白露',
          injection: { automaticEncounters: false },
          worldbook: expect.objectContaining({
            keys: expect.arrayContaining(['白露', '旅人']),
            content: '她是一位远行的旅人。',
          }),
        }),
      }),
    })));
  });

  it.each([
    ['entry ID', () => screen.queryByText(t('entryeditor.entryId'))],
    ['delete action', () => screen.queryByRole('button', { name: t('entryeditor.deleteEntry') })],
    ['worldbook conversion', () => screen.queryByRole('button', { name: t('entryeditor.convertToWorldbook') })],
    ['secondary keywords', () => screen.queryByRole('textbox', { name: t('worldbookfields.secondaryKeywords') })],
    ['entry note', () => screen.queryByRole('textbox', { name: t('worldbookfields.entryNameNote') })],
    ['always-active switch', () => screen.queryByRole('checkbox', { name: t('worldbookfields.alwaysActive') })],
    ['insertion position', () => screen.queryByRole('combobox', { name: t('worldbookfields.insertionPosition') })],
    ['advanced settings', () => screen.queryByText(t('worldbookfields.advancedSettings'))],
    ['data view', () => screen.queryByText(t('entryeditor.viewEntryDataReadOnly'))],
  ] as const)('omits the %s', (_control, query) => {
    renderSingleCharacter();
    expect(query()).not.toBeInTheDocument();
  });

  it('offers image editing', () => {
    renderSingleCharacter();
    expect(addImage()).toBeEnabled();
  });

  it('keeps character fields and image changes read-only when editing is unavailable', () => {
    renderSingleCharacter(false);
    expect(characterName()).toBeDisabled();
    expect(primaryKeywords()).toBeDisabled();
    expect(content()).toHaveAttribute('aria-readonly', 'true');
    expect(addImage()).toBeDisabled();
  });
});

describe('EntryWorkspace Tavern Helper scripts', () => {
  const scriptId = 'entry_019f7920-0000-7000-8000-000000000008';
  const scriptSummary = {
    entryId: scriptId, type: 'script', localId: null, label: 'Round counter', order: 0,
  } as const;
  const scriptList = (revision = 1) => entryList(revision, [...initialEntries, scriptSummary]);
  const scriptBlobId = `sha256:${'cd'.repeat(32)}`;
  function scriptReadModel(revision = 1, overrides: Partial<{ name: string; enabled: boolean; blobId: string }> = {}) {
    return {
      draftId,
      revision,
      contentVersion: 2,
      entryId: scriptId,
      entry: {
        type: 'script',
        name: overrides.name ?? 'Round counter',
        enabled: overrides.enabled ?? false,
        source: {
          kind: 'draft_private',
          privateObjectId: '019f7920-0000-7000-8000-000000000011',
          blobId: overrides.blobId ?? scriptBlobId,
          byteLength: 512,
        },
      },
    } satisfies WorkshopAuthoringEntryReadModel;
  }
  const exportedScript = {
    type: 'script', enabled: true, name: 'Round counter', content: 'export const rounds = 0;',
    info: '', button: { enabled: true, buttons: [] }, data: { rounds: 0 }, export_with: { data: true, button: true },
  };
  function preparedScript(uploadIntentId: string) {
    return {
      uploadIntentId,
      resourceKind: 'script',
      uploaded: {
        uploadIntentId, status: 'ready', resourceKind: 'script', blobId: scriptBlobId, byteLength: 512,
        reused: false, seed: { name: 'Round counter', enabled: true, localId: null },
      },
    };
  }
  const scriptName = () => screen.getByRole('textbox', { name: t('resourceentry.name') });
  const newEntryType = () => screen.getByRole('combobox', { name: t('entryworkspace.newEntryType') });

  it('lists findings that point into a script body on the script entry', () => {
    renderWorkspace({
      feedback: [{ entryId: scriptId, pointer: '/content/content', message: '脚本语法错误' }],
      initialEntry: scriptReadModel(),
      scriptEditingEnabled: true,
    });
    expect(screen.getByText('脚本语法错误')).toBeInTheDocument();
  });

  it.each([
    ['withholds', 'unavailable', false],
    ['offers', 'available', true],
  ] as const)('%s script creation while script editing is %s', (_outcome, _availability, scriptEditingEnabled) => {
    renderWorkspace({ scriptEditingEnabled });
    const option = within(newEntryType()).queryByRole('option', { name: t('entryworkspace.script') });
    if (scriptEditingEnabled) expect(option).toBeInTheDocument();
    else expect(option).not.toBeInTheDocument();
  });

  it('keeps the entry search and type filter when the section remounts after a section switch', () => {
    const { unmount } = renderWorkspace();
    fireEvent.change(screen.getByRole('textbox', { name: t('entryworkspace.searchEntries') }), { target: { value: 'Regex' } });
    fireEvent.change(screen.getByRole('combobox', { name: t('entryworkspace.filterEntryTypes') }), { target: { value: 'regex' } });
    unmount();

    renderWorkspace();
    expect(screen.getByRole('textbox', { name: t('entryworkspace.searchEntries') })).toHaveValue('Regex');
    expect(screen.getByRole('combobox', { name: t('entryworkspace.filterEntryTypes') })).toHaveValue('regex');
  });

  it('asks for a file instead of a name when creating a script', async () => {
    const user = userEvent.setup();
    renderWorkspace({ scriptEditingEnabled: true });

    await user.selectOptions(newEntryType(), 'script');

    expect(screen.queryByRole('textbox', { name: t('entryworkspace.newEntryName') })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('entryworkspace.importEntryFile') })).toBeEnabled();
  });

  it('creates a script only from an uploaded file, attached by the import after its upload', async () => {
    const user = userEvent.setup();
    const intentId = '019f7920-0000-7000-8000-000000000020';
    api.prepareEntryContent.mockResolvedValue(preparedScript(intentId));
    api.importEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(scriptList(2));
    renderWorkspace({ scriptEditingEnabled: true });

    await user.selectOptions(newEntryType(), 'script');
    await user.click(screen.getByRole('button', { name: t('entryworkspace.importEntryFile') }));
    pasteTavernJson(exportedScript);
    await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.previewConversionResults') }));
    await user.click(screen.getByRole('button', { name: t('tavernjsonimportsession.appendEntries', { value1: 1 }) }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledExactlyOnceWith({
      draftId, expectedRevision: 1, mode: 'append', entries: [],
      resourceAttachments: [{ uploadIntentId: intentId, name: 'Round counter', enabled: true, localId: null }],
    }));
    expect(api.prepareEntryContent).toHaveBeenCalledWith(expect.objectContaining({ draftId, resourceKind: 'script' }));
    expect(JSON.parse(api.prepareEntryContent.mock.calls[0]![0].nativeJson)).toMatchObject({
      type: 'script', name: 'Round counter', content: 'export const rounds = 0;',
    });
    expect(api.createEntry).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: scriptRowName('Round counter') })).toBeInTheDocument();
  });

  it('saves a script name and default switch as metadata without sending content', async () => {
    const user = userEvent.setup();
    api.updateEntryMetadata.mockResolvedValue({ revision: 2, changed: true });
    renderWorkspace({
      scriptEditingEnabled: true, initialList: scriptList(), initialEntry: scriptReadModel(),
    });

    await user.clear(scriptName());
    await user.type(scriptName(), 'Rounds');
    await user.click(screen.getByRole('switch', { name: t('resourceentry.enabledByDefault') }));
    await user.click(saveNow());

    await waitFor(() => expect(api.updateEntryMetadata).toHaveBeenLastCalledWith({
      draftId, entryId: scriptId, expectedRevision: expect.any(Number), name: 'Rounds', enabled: true,
    }));
    expect(api.updateEntry).not.toHaveBeenCalled();
  });

  it('offers no editor for the script body', () => {
    renderWorkspace({
      scriptEditingEnabled: true, initialList: scriptList(), initialEntry: scriptReadModel(),
    });

    expect(within(screen.getByRole('article', { name: 'Round counter' })).getAllByRole('textbox')).toEqual([scriptName()]);
  });

  it('replaces a script resource and reloads the entry with its identity unchanged', async () => {
    const user = userEvent.setup();
    const intentId = '019f7920-0000-7000-8000-000000000021';
    const replacedBlobId = `sha256:${'ef'.repeat(32)}`;
    api.prepareEntryContent.mockResolvedValue(preparedScript(intentId));
    api.attachEntryContent.mockResolvedValue({ draftId, entryId: scriptId, revision: 2, status: 'attached' });
    api.getEntry.mockResolvedValue(scriptReadModel(2, { blobId: replacedBlobId }));
    renderWorkspace({
      scriptEditingEnabled: true, initialList: scriptList(), initialEntry: scriptReadModel(),
    });

    const file = new File([JSON.stringify(exportedScript)], 'script.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => new TextEncoder().encode(JSON.stringify(exportedScript)).buffer,
    });
    await user.upload(screen.getByLabelText(t('resourceentry.replaceResource')), file);

    await waitFor(() => expect(api.attachEntryContent).toHaveBeenCalledWith({
      prepared: preparedScript(intentId),
      draftId,
      expectedRevision: 1,
      operation: { kind: 'replace', entryId: scriptId },
    }));
    expect(await screen.findByText(replacedBlobId.slice(7, 19))).toBeInTheDocument();
    expect(scriptName()).toHaveValue('Round counter');
  });

  describe('while script editing is unavailable', () => {
    function renderReadOnlyScripts() {
      const secondScript = {
        ...scriptSummary,
        entryId: 'entry_019f7920-0000-7000-8000-00000000000a',
        label: 'Status bar',
        order: 1,
      };
      renderWorkspace({
        initialList: entryList(1, [...initialEntries, scriptSummary, secondScript]),
        initialEntry: scriptReadModel(),
      });
    }

    it('keeps an existing script read-only', () => {
      renderReadOnlyScripts();

      expect(screen.getByText(t('entryeditor.scriptEditingUnavailable'))).toBeInTheDocument();
      expect(scriptName()).toBeDisabled();
      expect(screen.getByRole('button', { name: t('resourceentry.chooseReplacementFile') })).toBeDisabled();
    });

    it('locks the script order', () => {
      renderReadOnlyScripts();

      expect(moveDown('Round counter')).toBeDisabled();
      expect(screen.getByRole('button', { name: t('assetstylesworkspace.moveUp', { value1: 'Status bar' }) })).toBeDisabled();
    });
  });

  it('deletes a read-only script after saving pending order changes', async () => {
    const orderSave = deferred<{ revision: number; changed: boolean }>();
    api.reorderEntries.mockReturnValue(orderSave.promise);
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3));
    renderWorkspace({ initialList: scriptList(), initialEntry: scriptReadModel() });

    expect(screen.getByRole('button', { name: scriptRowName('Round counter') })).toBeInTheDocument();
    fireEvent.click(moveDown('A'));
    fireEvent.click(screen.getByRole('button', { name: t('entryeditor.deleteEntry') }));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: t('entryeditor.deleteEntry') });
    fireEvent.click(confirm);

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledTimes(1));
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(confirm).toBeDisabled();

    await act(async () => orderSave.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledExactlyOnceWith({
      draftId, entryId: scriptId, expectedRevision: 2,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('button', { name: scriptRowName('Round counter') })).not.toBeInTheDocument());
  });

  it('does not delete a script when the draft is read-only', () => {
    renderWorkspace({ editable: false, initialList: scriptList(), initialEntry: scriptReadModel() });

    expect(screen.getByRole('button', { name: t('entryeditor.deleteEntry') })).toBeDisabled();
  });

  it('does not delete a script if pending order changes cannot be saved', async () => {
    api.reorderEntries.mockRejectedValue(new Error('Save unavailable'));
    renderWorkspace({ initialList: scriptList(), initialEntry: scriptReadModel() });

    fireEvent.click(moveDown('A'));
    fireEvent.click(screen.getByRole('button', { name: t('entryeditor.deleteEntry') }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('entryeditor.deleteEntry') }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: t('entryeditor.deleteEntry') })).toBeEnabled());
    expect(api.deleteEntry).not.toHaveBeenCalled();
  });
});
