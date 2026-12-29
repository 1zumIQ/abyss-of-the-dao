/** @vitest-environment jsdom */

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { WorkshopDataError, WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { DraftMutationRequestError, WorkshopAuthoringApiError } from '../../failures';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from '@daoyuan/rules/entry/editor';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import type { WebMcpRegisterToolOptions, WebMcpTool } from '@daoyuan/webmcp/registration';

import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  type WorkshopAuthoringEntryList,
  type WorkshopAuthoringEntryReadModel,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { messages as authoringMessages } from '../../messages';
import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftCoordinator,
} from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { AutosaveStatus } from '../AutosaveStatus';
import { entryOrderGroupTitle, entryTypeLabel } from './kinds/presentation';
import { EntryWorkspace } from './EntryWorkspace';
import { EntryEditor } from './EntryEditor';
import { entryListLabel } from './entry-collection';
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { messages as assetMessages } from '../assets/messages';
import { messages } from './messages';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAssets = (key: keyof typeof assetMessages.en, parameters?: MessageParameters) =>
  translate(assetMessages, 'en', key, parameters);
const tAuthoring = (key: keyof typeof authoringMessages.en, parameters?: MessageParameters) =>
  translate(authoringMessages, 'en', key, parameters);
// The Workshop shell catalog owns ConfirmDialog's default cancel label.
const confirmDialogCancel = translate(workshopShellMessages, 'en', 'confirmdialog.cancel');
// @daoyuan/ui keeps the Markdown view tab labels private to MarkdownViewTabs.
const markdownSourceView = 'Source';
const markdownPreviewView = 'Preview';

const keywordDeleteName = (keyword: string) => t('fields.removeKeyword', { value1: keyword });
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
  listReplacementTargets: vi.fn(),
  searchRegistryTargets: vi.fn(),
  importEntries: vi.fn(),
  reorderEntries: vi.fn(),
  updateEntry: vi.fn(),
  updateEntryMetadata: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));

vi.mock('../../api/entries', () => api);
// Counts row renders: every row reads its label.
vi.mock('./entry-collection', { spy: true });
vi.mock('../../api/relations', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/relations')>(),
  getRelationsSection: api.getRelationsSection,
  searchRegistryTargets: api.searchRegistryTargets,
}));
vi.mock('../../api/replacements', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/replacements')>(),
  listReplacementTargets: api.listReplacementTargets,
  getReplacementOriginal: vi.fn(() => new Promise(() => {})),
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

const clock = installEffectTestClock();

/** Waits inside React's transaction so every update the awaited work causes is observable. */
async function waitForInAct(assertion: () => void): Promise<void> {
  await act(() => vi.waitFor(assertion));
}

const initialEntries: WorkshopAuthoringEntryList['entries'] = [
  { entryId: entryA, type: 'worldbook', operation: 'add', localId: 0, label: 'A', order: 0 },
  { entryId: entryB, type: 'character', operation: 'add', localId: 1, label: 'B', order: 1 },
  { entryId: entryC, type: 'worldbook', operation: 'add', localId: 2, label: 'C', order: 2 },
  { entryId: regexA, type: 'regex', operation: 'add', localId: regexLocalA, label: 'Regex A', order: 0 },
  { entryId: regexB, type: 'regex', operation: 'add', localId: regexLocalB, label: 'Regex B', order: 1 },
];

function entryList(
  revision = 1,
  entries: WorkshopAuthoringEntryList['entries'] = initialEntries,
): WorkshopAuthoringEntryList {
  return { draftId, revision, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entries };
}

function entryReadModel(
  entryId: string,
  label: string,
  revision: number,
  type: 'worldbook' | 'character' = 'worldbook',
): WorkshopAuthoringEntryReadModel {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Entry workspace test'),
    { type, label },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry || entry.type === 'script' || entry.operation !== 'add') {
    throw new TypeError(`Expected a ${type} addition fixture`);
  }
  return { draftId, revision, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entryId, entry };
}

const characterEntryReadModel = (entryId: string, label: string, revision: number) =>
  entryReadModel(entryId, label, revision, 'character');
/** Worldbook entry A at the initial revision. */
const worldbookA = () => entryReadModel(entryA, 'A', 1);
/** Character entry B at the initial revision. */
const characterB = (label = 'B') => characterEntryReadModel(entryB, label, 1);

/** Entry A with recursion open, then the given recursion extensions applied at `revision`. */
function recursiveEntryReadModel(
  revision = 1,
  extensions: Readonly<{ exclude_recursion?: boolean; prevent_recursion?: boolean }> = {},
): WorkshopAuthoringEntryReadModel {
  const model = entryReadModel(entryA, 'A', revision);
  if (model.entry.type !== 'worldbook' || model.entry.operation !== 'add') {
    throw new TypeError('Expected worldbook addition fixture');
  }
  Object.assign(model.entry.content.worldbook.extensions, { prevent_recursion: false, ...extensions });
  return model;
}

function entryWithImages(): WorkshopAuthoringEntryReadModel {
  const model = worldbookA();
  if (model.entry.type === 'regex' || model.entry.type === 'script' || model.entry.operation !== 'add') {
    throw new TypeError('Expected an entity addition fixture');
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
    validationUnavailable: false,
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
  const tree = (scopeKey: string) => (
    <clock.Provider>
      <WorkshopDataProvider scopeKey={scopeKey}>
        <DraftEditorProvider
          draftId={draftId}
          revision={initialList.revision}
          editor={options.editor}
          scriptEditingEnabled={options.scriptEditingEnabled}
        >
          <AuthoringIssuesProvider editor={options.editor ?? editorReadModel(options.feedback)}>
            <TooltipProvider>
            <EntryWorkspace
              assets={{ draftId, revision: initialList.revision, assets: [] }}
              editable={options.editable ?? true}
              initialEntry={options.initialEntry ?? null}
              initialList={initialList}
            />
            </TooltipProvider>
            <AutosaveStatus compact />
            {options.onNavigate ? (
              <a href={`/workshop/drafts/${draftId}/basic`} onClick={options.onNavigate}>
                {"Basic info"}</a>
            ) : null}
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>
    </clock.Provider>
  );
  const view = render(tree('account-a'));
  return { ...view, switchAccount: () => view.rerender(tree('account-b')) };
}

/** The names of the worldbook and character rows, in list order. `hidden` reads the list behind a modal dialog. */
function displayedEntryLabels({ hidden = false }: { hidden?: boolean } = {}): readonly string[] {
  const group = screen.getByRole('region', { name: entryOrderGroupTitle('worldbook', 'en'), hidden });
  return [...group.querySelectorAll<HTMLButtonElement>('.c-row__main')].map((button) => button.getAttribute('aria-label') ?? '');
}

/** The list row that opens an entry; it is named by the entry's name alone. */
function entrySelectionButton(label: string): HTMLButtonElement {
  return screen.getByRole('button', { name: label });
}

const scriptRowName = (label: string) => label;

const nameField = () => screen.getByRole('textbox', { name: t('fields.name') });
const saveNow = () => screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') });
/** A row's reorder grip; Alt+Arrow keys on it move the entry one place. */
const grip = (label: string, hidden = false) => screen.getByRole('button', {
  name: t('entryordergroup.reorder', { value1: label }),
  hidden,
});
function moveDown(label: string) {
  fireEvent.keyDown(grip(label), { key: 'ArrowDown', altKey: true });
}
const savedStatus = () => screen.getByRole('status', { name: t('compactStateCopy.saved') });
const bulkSelection = () => screen.getByRole('button', { name: t('browser.selectEntries') });
const selectionBox = (label: string) => screen.getByRole('checkbox', { name: t('entryordergroup.select', { value1: label }) });
const search = () => screen.getByRole('searchbox', { name: t('browser.searchLabel') });
const typeFilterButton = () => screen.getByRole('button', { name: /^Type: /u });
/** Picks a type in the list's type filter menu (Radix menus open on pointer down). */
function filterByType(label: string) {
  fireEvent.pointerDown(typeFilterButton(), { button: 0, ctrlKey: false, pointerType: 'mouse' });
  fireEvent.click(screen.getByRole('menuitemradio', { name: label }));
}
const newButton = () => screen.getByRole('button', { name: t('browser.new') });
/** Opens the New entry popover and returns it. */
function openComposer(): HTMLElement {
  fireEvent.click(newButton());
  return screen.getByRole('dialog', { name: t('browser.newEntry') });
}
/** Creates a worldbook entry by name through the New entry popover. */
function createWorldbookEntry(label: string) {
  const composer = openComposer();
  fireEvent.change(composer.querySelector<HTMLTextAreaElement>('#entry-new-name')!, { target: { value: label } });
  fireEvent.click(within(composer).getByRole('button', { name: t('browser.createType', { value1: 'worldbook' }) }));
}
/** Opens the Tavern JSON import from the New entry popover. */
function openTavernImport() {
  fireEvent.click(within(openComposer()).getByRole('button', { name: new RegExp(`^${escapeRegExp(t('entryworkspace.importTavernJson'))}`, 'u') }));
}
const preventDefault = (event: React.MouseEvent<HTMLAnchorElement>) => {
  event.preventDefault();
};

async function startSelection(user: ReturnType<typeof userEvent.setup>, labels: readonly string[]) {
  await user.click(bulkSelection());
  for (const label of labels) {
    await user.click(selectionBox(label));
  }
}

async function confirmBatchDeletion(user: ReturnType<typeof userEvent.setup>, count: number) {
  await user.click(screen.getByRole('button', { name: t('browser.deleteSelected') }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', {
    name: t(count === 1 ? 'entryworkspace.deleteEntriesOne' : 'entryworkspace.deleteEntries', { value1: count }),
  }));
}

/** Chooses `value` as a JSON file in the open import session, which then reviews it. */
async function chooseTavernJson(value: unknown) {
  const source = JSON.stringify(value);
  const file = new File([source], 'import.json', { type: 'application/json' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(source).buffer });
  fireEvent.change(await screen.findByLabelText(t('tavernimport.sourceFile'), { selector: 'input' }), { target: { files: [file] } });
  await screen.findByText(t('tavernimport.stepReview'));
}

const importedLore = { entries: { 7: { uid: 7, comment: 'Imported lore', content: 'Snow lore' } } };

/** Chooses `value` as a file in the open import session, reviews it and appends its one entry. */
async function appendTavernImport(user: ReturnType<typeof userEvent.setup>, value: unknown) {
  await chooseTavernJson(value);
  await user.click(screen.getByRole('button', { name: t('tavernimport.confirmAppendOne') }));
}

/** Opens the entry header's more menu (Radix menus open on pointer down) and returns its items. */
function openEntryMenu(): HTMLElement {
  fireEvent.pointerDown(screen.getByRole('button', { name: /^More actions for /u }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
  return screen.getByRole('menu');
}

/** Deletes the open entry through its confirmation dialog; returns the confirm button. */
function confirmEntryDeletion(): HTMLElement {
  fireEvent.click(within(openEntryMenu()).getByRole('menuitem', { name: t('head.delete') }));
  const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: t('entryeditor.deleteEntry') });
  fireEvent.click(confirm);
  return confirm;
}

const entriesWithout = (...removed: readonly string[]) =>
  initialEntries.filter(({ entryId }) => !removed.includes(entryId));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  api.getRelationsSection.mockResolvedValue({ draftId, revision: 1, dependencies: {}, conflicts: {} });
  // A replacement looks up its owner's versions; most tests here need none.
  api.searchRegistryTargets.mockResolvedValue([]);
  api.listReplacementTargets.mockResolvedValue({ ownerId: 'daoyuan.core', ownerVersion: '0.0.0', entries: [] });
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
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'modelContext');
});

describe('EntryWorkspace bulk deletion', () => {
  const selectAll = () => screen.getByRole('checkbox', { name: t('entryworkspace.selectAllCurrentResults') });
  /** The delete button, after checking the bar counts `count` selected entries. */
  const deleteSelected = (count: number) => {
    expect(screen.getByText(new RegExp(`^${count} of \\d+ selected$`, 'u'))).toBeInTheDocument();
    return screen.getByRole('button', { name: t('browser.deleteSelected') });
  };
  it('marks select-all as partial, then selects every visible entry', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);
    expect(selectAll()).toBePartiallyChecked();

    await user.click(selectAll());

    expect(deleteSelected(5)).toBeEnabled();
  });

  it.each([
    ['type filter', async () => {
      filterByType('Regex');
    }, 2],
    ['search', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(search(), 'Regex A');
    }, 1],
  ] as const)('selects only the entries a %s shows', async (_change, narrow, visible) => {
    const user = userEvent.setup();
    renderWorkspace();
    await narrow(user);
    await startSelection(user, []);

    await user.click(selectAll());

    expect(deleteSelected(visible)).toBeEnabled();
  });

  it('keeps the selection and returns focus when deletion is cancelled', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);
    const remove = deleteSelected(1);
    await user.click(remove);

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmDialogCancel }));

    await waitFor(() => expect(remove).toHaveFocus());
    expect(selectionBox('A')).toBeChecked();
    expect(api.deleteEntries).not.toHaveBeenCalled();
  });

  it('returns focus to Select and restores reordering on exit', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await startSelection(user, ['A']);

    await user.click(screen.getByRole('button', { name: t('browser.done') }));

    await waitFor(() => expect(bulkSelection()).toHaveFocus());
    expect(grip('A')).toBeEnabled();
  });

  describe('with a pending entry edit and reorder', () => {
    beforeEach(() => {
      api.getEntryList.mockResolvedValue(entryList(4, entriesWithout(entryA, regexA)));
      api.updateEntry.mockResolvedValue({ revision: 2, changed: true });
      api.reorderEntries.mockResolvedValue({ revision: 3, changed: true });
      api.deleteEntries.mockResolvedValue({ revision: 4, changed: true });
    });

    function renderEditedWorkspace() {
      renderWorkspace({ initialEntry: worldbookA() });
      fireEvent.change(nameField(), { target: { value: 'Changed A' } });
      moveDown('A');
    }

    it('closes the open entry when selection starts', async () => {
      const user = userEvent.setup();
      renderEditedWorkspace();

      await user.click(bulkSelection());

      expect(screen.queryByRole('textbox', { name: t('fields.name') })).not.toBeInTheDocument();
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
      await waitFor(() => expect(bulkSelection()).toHaveFocus());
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
    expect(within(dialog).getByRole('button', { name: t('entryworkspace.deleteEntriesOne') })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: t('entryworkspace.selectAllCurrentResults'), hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('browser.done'), hidden: true })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => response.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('retains selection and displays a failed deletion before allowing retry', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValueOnce(new DraftMutationRequestError('删除服务暂时不可用'));
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert', { name: t('entryworkspace.entryActions') }))
      .toHaveTextContent(t('entryworkspace.theSelectedEntriesCouldNotBeDeleted'));
    expect(selectionBox('A')).toBeChecked();
    expect(deleteSelected(1)).toBeEnabled();
  });

  it('reports a committed deletion whose reload fails and blocks further writes', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockRejectedValue(new WorkshopDataError('request-failed', '列表不可用'));
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.getByRole('alert', { name: t('entryworkspace.entryActionResults') }))
      .toHaveTextContent(t('entryworkspace.deletionCompletedButTheEntryListCouldNotBe')));
    expect(bulkSelection()).toBeDisabled();
    expect(newButton()).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('does not offer deletion for read-only drafts', () => {
    renderWorkspace({ editable: false });
    expect(bulkSelection()).toBeDisabled();
  });

  it('keeps the current editor open if its pending changes cannot be saved', async () => {
    const user = userEvent.setup();
    api.updateEntry.mockRejectedValue(new DraftMutationRequestError('Save unavailable'));
    renderWorkspace({ initialEntry: worldbookA() });
    fireEvent.change(nameField(), { target: { value: '未保存内容' } });
    await user.click(bulkSelection());
    expect(nameField()).toHaveValue('未保存内容');
    expect(screen.queryByRole('checkbox', { name: t('entryworkspace.selectAllCurrentResults') })).not.toBeInTheDocument();
  });

  it('requires a reload after a revision conflict without retrying the deletion', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValue(new DraftRevisionConflictError());
    renderWorkspace();
    await startSelection(user, ['A']);
    await confirmBatchDeletion(user, 1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(selectionBox('A')).toBeChecked();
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
    expect(bulkSelection()).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('complementary')).toHaveFocus());
    expect(newButton()).toBeEnabled();
  });
});

describe('EntryWorkspace replacements', () => {
  it('keeps the list rendered while a replacement is selected', async () => {
    const replacementId = 'entry_019f7920-0000-7000-8000-0000000000aa';
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.character.baixue' } as const;
    // A replacement's section value wraps its entry with the owner version; the
    // list's issue count must not read it as an addition.
    renderWorkspace({
      initialList: entryList(1, [...initialEntries, { entryId: replacementId, type: 'character', operation: 'replace', target }]),
      initialEntry: {
        draftId, revision: 1, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entryId: replacementId,
        entry: { type: 'character', operation: 'replace', target, patch: [] },
      } as WorkshopAuthoringEntryReadModel,
    });

    expect(await screen.findByRole('heading', { name: target.entryId })).toBeVisible();
    expect(screen.getByRole('button', { name: target.entryId, current: true }).closest('li')).toHaveClass('is-current');
  });

  it('names a replacement row by its target at the latest owner version and keeps the full ID in its tooltip', async () => {
    const replacementId = 'entry_019f7920-0000-7000-8000-0000000000ab';
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.xuantian' } as const;
    api.searchRegistryTargets.mockResolvedValue([{
      kind: 'core', targetId: 'daoyuan.core', availableVersions: ['5.7.0', '5.6.0'],
      availableVersionsTruncated: false, knownCoreDependencyPath: [],
    }]);
    // The Draft declares no dependency on the owner, so the row reads the latest version.
    api.listReplacementTargets.mockImplementation(async (ownerId: string, ownerVersion: string) => ({
      ownerId,
      ownerVersion,
      entries: [{ entryId: target.entryId, kind: 'worldbook', label: ownerVersion === '5.7.0' ? '玄天' : '旧名' }],
    }));
    renderWorkspace({
      initialList: entryList(1, [...initialEntries, { entryId: replacementId, type: 'worldbook', operation: 'replace', target }]),
    });

    const row = await screen.findByRole('button', { name: '玄天' });
    expect(within(row).queryByText(target.entryId)).toBeNull();
    act(() => { row.focus(); });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(target.entryId);
  });
});

describe('EntryWorkspace character switches', () => {
  it('keeps pool choices independent when the parent entry is toggled', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterB('雪') });
    const rankings = screen.getByRole('switch', { name: t('fields.beautyRankings') });
    const encounters = screen.getByRole('switch', { name: t('fields.automaticEncounters') });
    const enabled = screen.getByRole('switch', { name: t('fields.enabled') });
    expect(rankings).toBeChecked();
    expect(encounters).toBeChecked();
    await user.click(rankings);
    await user.click(enabled);
    expect(encounters).toBeDisabled();
    await user.click(enabled);
    expect(rankings).not.toBeChecked();
    expect(encounters).toBeChecked();
    await user.click(encounters);
    expect(encounters).not.toBeChecked();
  });
});

describe('EntryWorkspace entry fields', () => {
  it.each([
    ['worldbook', worldbookA, 'fields.mvuScope.update', 'update'],
    ['character', characterB, 'fields.mvuScope.plot', 'plot'],
  ] as const)('saves %s MVU delivery without editing names, keywords or content', async (_, fixture, option, mvuScope) => {
    const user = userEvent.setup();
    const initialEntry = fixture();
    renderWorkspace({ initialEntry });
    const scope = within(screen.getByRole('group', { name: t('fields.mvuScope') }));
    expect(scope.getByRole('button', { name: t('fields.mvuScope.default') })).toHaveAttribute('aria-pressed', 'true');
    await user.click(scope.getByRole('button', { name: t(option) }));
    await user.click(saveNow());
    const { entry } = initialEntry;
    if (entry.operation !== 'add' || !('content' in entry)) throw new Error('Expected an entity addition');
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: { ...entry, content: { ...entry.content, mvuScope } },
    })));
  });

  it('removes the MVU tag when delivery returns to default', async () => {
    const user = userEvent.setup();
    const initialEntry = worldbookA();
    const { entry } = initialEntry;
    if (entry.operation !== 'add' || entry.type !== 'worldbook') throw new Error('Expected a worldbook addition');
    renderWorkspace({ initialEntry: {
      ...initialEntry, entry: { ...entry, content: { ...entry.content, mvuScope: 'plot' } },
    } });
    const scope = within(screen.getByRole('group', { name: t('fields.mvuScope') }));
    expect(scope.getByRole('button', { name: t('fields.mvuScope.plot') })).toHaveAttribute('aria-pressed', 'true');
    await user.click(scope.getByRole('button', { name: t('fields.mvuScope.default') }));
    await user.click(saveNow());
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({ entry })));
  });

  it('returns from content preview and focuses source when its issue is selected', async () => {
    renderWorkspace({
      feedback: [{ entryId: entryA, pointer: '/content/worldbook/content', message: '正文资源引用无效' }],
      initialEntry: worldbookA(),
    });
    const views = screen.getByRole('group', { name: t('fields.contentView') });
    fireEvent.click(within(views).getByRole('button', { name: markdownPreviewView }));
    await screen.findByLabelText(t('fields.contentPreview'));

    fireEvent.click(screen.getByRole('button', { name: '正文资源引用无效' }));

    const source = await screen.findByLabelText(t('fields.content'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(views).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps real keyboard input and validates the field after blur', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: worldbookA() });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.type(nameField(), ' ');

    expect(nameField()).toHaveValue('A ');
    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();

    await user.tab();

    expect(within(editor).getByRole('status')).toBeInTheDocument();
  });

  it.each([
    ['worldbook', () => worldbookA()],
    ['character', () => characterB()],
  ] as const)('leaves an unchanged %s name saved after blur', async (_kind, fixture) => {
    renderWorkspace({ initialEntry: fixture() });

    const name = nameField();
    fireEvent.focus(name);
    fireEvent.blur(name);

    expect(screen.queryByRole('button', { name: t('autosavestatus.saveChangesNow') })).not.toBeInTheDocument();
    await clock.advance(10_000);
    expect(api.updateEntry).not.toHaveBeenCalled();
  });

  it('finds an entry by its ID and ignores spaces around the search', () => {
    renderWorkspace({ initialEntry: worldbookA() });

    fireEvent.change(search(), { target: { value: ` ${entryA} ` } });

    expect(entrySelectionButton('A')).toBeInTheDocument();
    expect(screen.queryByText('Regex A')).not.toBeInTheDocument();
  });

  it('keeps unsaved selected content while searching and filtering the entry browser', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: worldbookA() });
    await user.type(nameField(), ' edited');

    await user.type(search(), 'Regex A');
    expect(search()).toHaveFocus();
    filterByType('Regex');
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

    const current = within(screen.getByRole('region', { name: entryOrderGroupTitle('worldbook', 'en') }))
      .getByRole('button', { current: true });
    const row = current.closest('li')!;
    const issueCount = t('entryissuecount.pendingIssues', { value1: 1 });
    expect(within(row).getByTitle(issueCount)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t('entryeditor.disableRecursion') }));

    expect(within(row).queryByTitle(issueCount)).not.toBeInTheDocument();
    expect(current).toHaveAttribute('aria-current', 'true');
  });

  it('shows current entry JSON only while the read-only data view is open', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: worldbookA() });
    const summary = screen.getByText(t('entryeditor.viewEntryDataReadOnly'));
    expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument();

    await user.click(summary);
    expect(await screen.findByText(/"displayName": "A"/u)).toBeInTheDocument();
    await user.click(summary);

    await waitFor(() => expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument());
  });

  it('shows unsaved edits in the read-only data view', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: worldbookA() });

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

    expect(screen.getByRole('checkbox', { name: t('fields.preventRecursion') })).toHaveFocus();
  });

  it('disables recursion for the current entry from the warning action', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursion') }));

    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: t('fields.preventRecursion'), hidden: true })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: t('fields.excludeRecursion'), hidden: true })).toBeChecked();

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
    api.getEntry.mockResolvedValue(recursiveEntryReadModel(3, { prevent_recursion: true }));
    api.disableEntryRecursion.mockResolvedValue({ revision: 3, changed: true });
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursionForAllEntries') }));

    await waitFor(() => expect(api.disableEntryRecursion).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
    }));
    await waitFor(() => expect(within(editor).queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: t('fields.preventRecursion'), hidden: true })).toBeChecked();
  });

  it('saves both the disabled recursion and text typed while it was being disabled for every entry', async () => {
    const user = userEvent.setup();
    const bulkWrite = deferred<{ revision: number; changed: boolean }>();
    api.disableEntryRecursion.mockReturnValueOnce(bulkWrite.promise);
    api.getEntry.mockResolvedValue(recursiveEntryReadModel(3, { exclude_recursion: true, prevent_recursion: true }));
    api.updateEntry.mockResolvedValue({ revision: 4, changed: true });
    renderWorkspace({ initialEntry: recursiveEntryReadModel() });
    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: t('entryeditor.disableRecursionForAllEntries') }));
    await user.type(nameField(), ' edited');

    await act(async () => bulkWrite.resolve({ revision: 3, changed: true }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: t('fields.preventRecursion'), hidden: true })).toBeChecked());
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
    const characterName = () => screen.getByRole('textbox', { name: t('fields.name') });

    async function enterName(user: ReturnType<typeof userEvent.setup>, value: string) {
      await user.clear(characterName());
      await user.type(characterName(), value);
      await user.tab();
    }

    it('focuses the name from its invalid-name issue', async () => {
      const user = userEvent.setup();
      renderWorkspace({ initialEntry: characterB('雪') });
      await enterName(user, '雪_夜');

      await user.click(screen.getByRole('button', { name: invalidNameIssue() }));

      expect(characterName()).toHaveFocus();
      expect(characterName()).toHaveValue('雪_夜');
    });

    it('clears the invalid-name issue once the name is corrected', async () => {
      const user = userEvent.setup();
      renderWorkspace({ initialEntry: characterB('雪') });
      await enterName(user, '雪_夜');

      await enterName(user, '艾琳·夜风');

      expect(screen.queryByRole('button', { name: invalidNameIssue() })).not.toBeInTheDocument();
      expect(characterName()).toHaveValue('艾琳·夜风');
    });

    function renderCharacterWithKeys(keys: string[], secondaryKeys?: string[]) {
      const model = characterB('雪');
      if (model.entry.type !== 'character' || model.entry.operation !== 'add') {
        throw new Error('Expected character addition fixture');
      }
      model.entry.content.worldbook.keys = keys;
      if (secondaryKeys) model.entry.content.worldbook.secondary_keys = secondaryKeys;
      renderWorkspace({ initialEntry: model });
    }
    const renderKeyedCharacter = () => renderCharacterWithKeys(['雪', '艾', '别名'], ['冬季']);

    it('keeps an unrelated keyword that a partially typed name matches', async () => {
      const user = userEvent.setup();
      renderKeyedCharacter();
      await user.clear(characterName());

      await user.type(characterName(), '艾琳');

      expect(screen.getByRole('button', { name: keywordDeleteName('艾') })).toBeInTheDocument();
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
      const user = userEvent.setup();
      renderCharacterWithKeys(['冬季']);
      expect(screen.queryByRole('button', { name: t('autosavestatus.saveChangesNow') })).not.toBeInTheDocument();

      await user.click(characterName());
      await user.tab();

      expect(screen.getByRole('button', { name: keywordDeleteName('雪') })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: keywordDeleteName('冬季') })).toBeInTheDocument();
    });
  });

  it('does not create name keys when renaming a normal worldbook', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: worldbookA() });
    await user.clear(nameField());
    await user.type(nameField(), '普通世界书');
    await user.tab();
    const anyKeywordDelete = new RegExp(`^${escapeRegExp(keywordDeleteName(''))}`, 'u');
    expect(screen.queryByRole('button', { name: anyKeywordDelete })).not.toBeInTheDocument();
  });

  it.each([
    ['character to a worldbook', 'head.convertToWorldbook', entryB, 'worldbook', () => characterB()],
    ['worldbook to a character', 'head.convertToCharacter', entryA, 'character', () => worldbookA()],
  ] as const)('converts a %s through the discriminant-only command', async (_change, action, entryId, targetType, fixture) => {
    api.getEntry.mockResolvedValue(entryReadModel(entryId, entryId === entryA ? 'A' : 'B', 2, targetType));
    renderWorkspace({ initialEntry: fixture() });

    fireEvent.click(within(openEntryMenu()).getByRole('menuitem', { name: t(action) }));

    await waitFor(() => expect(api.convertEntry).toHaveBeenCalledWith({
      draftId,
      entryId,
      expectedRevision: 1,
      targetType,
    }));
  });

  it('shares an entry read when the author reselects a pending row', async () => {
    const user = userEvent.setup();
    const read = deferred<WorkshopAuthoringEntryReadModel>();
    api.getEntry.mockReturnValue(read.promise);
    renderWorkspace();

    await user.click(entrySelectionButton('B'));
    await user.click(entrySelectionButton('B'));
    await act(async () => read.resolve(entryReadModel(entryB, 'B', 1)));

    expect(await screen.findByRole('article', { name: 'B' })).toBeInTheDocument();
    expect(api.getEntry).toHaveBeenCalledTimes(1);
  });

  it('does not join a previous account’s pending entry read', async () => {
    const user = userEvent.setup();
    const previous = deferred<WorkshopAuthoringEntryReadModel>();
    api.getEntry.mockReturnValueOnce(previous.promise).mockResolvedValueOnce(entryReadModel(entryB, 'New selection', 1));
    const view = renderWorkspace();

    await user.click(entrySelectionButton('B'));
    view.switchAccount();
    await user.click(entrySelectionButton('B'));
    await act(async () => previous.resolve(entryReadModel(entryB, 'Previous selection', 1)));

    expect(nameField()).toHaveValue('New selection');
  });

  it('ignores a pending entry response after an account change without requiring a new selection', async () => {
    const user = userEvent.setup();
    const previous = deferred<WorkshopAuthoringEntryReadModel>();
    api.getEntry.mockReturnValueOnce(previous.promise);
    const view = renderWorkspace();

    await user.click(entrySelectionButton('B'));
    view.switchAccount();
    await act(async () => previous.resolve(entryReadModel(entryB, 'Previous selection', 1)));

    expect(screen.getByText(t('browser.nothingOpen'))).toBeInTheDocument();
  });

  it('moves focus between the master list and loaded detail', async () => {
    api.getEntry.mockResolvedValue(entryReadModel(entryB, 'B', 1));
    renderWorkspace();

    const entryButton = entrySelectionButton('B');
    fireEvent.click(entryButton);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'B' })).toHaveFocus();
    });
    expect(entryButton).toHaveAttribute('aria-current', 'true');

    fireEvent.click(screen.getByRole('button', { name: t('entryworkspace.contentEntries') }));
    await waitFor(() => expect(entryButton).toHaveFocus());
    expect(entryButton).not.toHaveAttribute('aria-current');
  });
});

describe('EntryWorkspace entry images', () => {
  const fixtures = [
    ['worldbook', () => worldbookA()],
    ['character', () => characterB()],
  ] as const;
  const theme = () => screen.getByRole('textbox', { name: t('fields.theme') });
  const addImage = () => screen.getByRole('button', { name: t('fields.addImage') });
  const imageCard = (position: number) => screen.getByRole('button', {
    name: t('fields.changeImageNumber', { value1: position }),
  });

  /** Uploads one image through the add dialog's drop zone. */
  async function addUploadedImage(file = new File(['portrait'], 'portrait.png', { type: 'image/png' })) {
    preparePortraitUpload();
    fireEvent.click(addImage());
    fireEvent.drop(await screen.findByRole('button', { name: new RegExp(escapeRegExp(tAssets('imagepicker.dropImages')), 'u') }), {
      dataTransfer: { files: [file] },
    });
    await waitFor(() => expect(imageCard(1)).toBeInTheDocument());
    return file;
  }

  it.each(fixtures)('adds an uploaded %s image with the default theme', async (_kind, fixture) => {
    renderWorkspace({ initialEntry: fixture() });

    await addUploadedImage();

    expect(imageCard(1)).toBeInTheDocument();
    expect(theme()).toHaveValue('default');
  });

  it.each(fixtures)('saves the edited image theme, tags, and comment of a %s entry', async (_kind, fixture) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: fixture() });
    await addUploadedImage();

    await user.clear(theme());
    await user.type(theme(), 'night');
    await user.type(screen.getByRole('textbox', { name: t('fields.noteOptional') }), 'Night scene');
    await user.type(screen.getByRole('textbox', { name: t('fields.addTag') }), 'snow');
    await user.keyboard('{Enter}');
    await user.click(saveNow());

    expect(screen.getByRole('textbox', { name: t('fields.addTag') })).toHaveValue('');
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      draftId,
      entryId: fixture().entryId,
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [{
            assetId: portraitAssetId,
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
    renderWorkspace({ initialEntry: characterB() });

    const file = await addUploadedImage();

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
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(imageCard(1)).toBeInTheDocument();
  });

  it('immediately saves the first image dropped on an empty entry', async () => {
    preparePortraitUpload();
    renderWorkspace({ initialEntry: characterB() });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(addImage(), { dataTransfer: { files: [file] } });

    expect(await screen.findByRole('button', { name: t('fields.changeImageNumber', { value1: 1 }) })).toBeInTheDocument();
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
    api.updateEntry.mockRejectedValueOnce(new DraftMutationRequestError('entry save unavailable'));
    renderWorkspace({ initialEntry: characterB() });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(addImage(), { dataTransfer: { files: [file] } });

    expect(await screen.findByRole('button', { name: t('fields.changeImageNumber', { value1: 1 }) })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: t('stateCopy.saveFailedClickToRetry') }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).not.toBeInTheDocument();
  });

  const dayImage = expect.objectContaining({ theme: 'day', comment: 'Day scene' });
  const nightImage = expect.objectContaining({ theme: 'night', comment: 'Night scene' });

  it.each([
    ['a moved image order', 'fields.moveImageDown', [nightImage, dayImage]],
    ['an image deletion', 'fields.deleteImageNumber', [nightImage]],
  ] as const)('saves %s', async (_change, action, images) => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: t(action, { value1: 1 }) }));
    fireEvent.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({ images }),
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
    fireEvent.click(screen.getByRole('button', { name: t('fields.deleteImageNumber', { value1: 1 }) }));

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
    expect(screen.getByRole('button', { name: t('fields.imageLabel', { value1: 1 }) }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: t('fields.previousImage') })).toBeDisabled();
  });

  it('pages between images with the thumbnail strip and the arrows', () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: t('fields.imageLabel', { value1: 2 }) }));
    expect(theme()).toHaveValue('night');
    expect(screen.getByRole('button', { name: t('fields.nextImage') })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: t('fields.previousImage') }));
    expect(theme()).toHaveValue('day');
    fireEvent.click(screen.getByRole('button', { name: t('fields.nextImage') }));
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
    const onNavigate = vi.fn(preventDefault);
    renderWorkspace({ onNavigate });

    moveDown('A');
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);

    fireEvent.click(screen.getByRole('link', { name: 'Basic info' }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledWith(expectedMoveAOrder));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(savedStatus()).toBeInTheDocument();
  });

  it('coalesces consecutive worldbook and Regex moves into one latest-value save', async () => {
    renderWorkspace();

    moveDown('A');
    moveDown('A');
    moveDown('Regex A');

    expect(api.reorderEntries).not.toHaveBeenCalled();
    await clock.advance(10_000);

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
    moveDown('A');
    await user.click(entrySelectionButton('C'));
    await user.click(saveNow());
    await waitFor(() => expect(savedStatus()).toBeInTheDocument());

    await act(async () => staleRead.resolve(entryReadModel(entryC, 'C', 1)));
    await user.type(await screen.findByRole('textbox', { name: t('fields.name') }), ' edited');
    await user.click(saveNow());

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entryId: entryC,
      expectedRevision: 2,
    })));
  });

  describe('after an ordering revision conflict', () => {
    const onNavigate = vi.fn(preventDefault);

    async function renderConflicted() {
      api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError('草稿版本冲突'));
      onNavigate.mockClear();
      renderWorkspace({ onNavigate });
      moveDown('A');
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

      moveDown('A');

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
      { entryId: newEntryId, type: 'worldbook', operation: 'add', localId: 3, label: 'New', order: 3 },
      initialEntries[3]!,
      initialEntries[4]!,
    ]));
    api.getEntry.mockResolvedValue(entryReadModel(newEntryId, 'New', 3));
    renderWorkspace();

    moveDown('A');
    createWorldbookEntry('New');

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

  it('creates the entry on Enter, and keeps the popover and the name when that fails', async () => {
    const user = userEvent.setup();
    api.createEntry.mockRejectedValueOnce(new WorkshopAuthoringApiError(503, 'WORKSHOP_UNAVAILABLE', 'Unavailable'));
    renderWorkspace();
    const composer = openComposer();
    const name = within(composer).getByRole('textbox', { name: new RegExp(`^${escapeRegExp(t('browser.name'))}`, 'u') });
    await user.type(name, 'New{Enter}');

    expect(await screen.findByRole('alert', { name: t('entryworkspace.entryActions'), hidden: true })).toBeInTheDocument();
    expect(composer).toBeInTheDocument();
    expect(name).toHaveValue('New');

    await user.type(name, 'er{Enter}');
    expect(await screen.findByRole('article', { name: 'New' })).toBeInTheDocument();
    expect(api.createEntry).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'worldbook', label: 'Newer' }));
    expect(composer).not.toBeInTheDocument();
  });

  it('keeps the name and type of a new entry through bulk selection', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    const composer = openComposer();
    await user.click(within(composer).getByRole('button', { name: entryTypeLabel('character', 'en') }));
    await user.type(within(composer).getByRole('textbox'), 'Snow');
    await user.keyboard('{Escape}');
    await user.click(bulkSelection());
    await user.click(await screen.findByRole('button', { name: t('browser.done') }));

    const reopened = openComposer();
    expect(within(reopened).getByRole('textbox')).toHaveValue('Snow');
    expect(within(reopened).getByRole('button', { name: entryTypeLabel('character', 'en') })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders no list row while a new entry is named', async () => {
    renderWorkspace();
    const name = openComposer().querySelector('textarea')!;
    vi.mocked(entryListLabel).mockClear();
    await userEvent.setup().type(name, 'Snow');
    expect(name).toHaveValue('Snow');
    expect(entryListLabel).not.toHaveBeenCalled();
  });

  it('flushes ordering before a replace import and unloads the replaced selection', async () => {
    api.importEntries.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, [{
      entryId: newEntryId,
      type: 'worldbook',
      operation: 'add',
      localId: 7,
      label: 'Imported lore',
      order: 0,
    }]));
    renderWorkspace({ initialEntry: worldbookA() });

    moveDown('A');
    openTavernImport();
    await chooseTavernJson(importedLore);
    fireEvent.click(screen.getByRole('button', { name: t('tavernjsonimportsession.replace') }));
    fireEvent.click(screen.getByRole('button', { name: t('tavernimport.confirmReplaceOne') }));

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

    openTavernImport();
    await appendTavernImport(user, importedLore);
    const appended = t('entryworkspace.appendedImportedEntries', { value1: 1 });
    expect(await screen.findByRole('status', { name: t('entryworkspace.importResults') })).toHaveTextContent(appended);

    moveDown('A');
    await user.click(saveNow());

    const conflict = tAuthoring('presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe');
    const workspace = screen.getByRole('region', { name: t('entryworkspace.contentEntries') });
    const error = await within(workspace).findByRole('alert');
    expect(error).toHaveTextContent(conflict);
    expect(error).not.toHaveTextContent(appended);
  });

  it('reports a committed import separately when its authoritative list refresh fails', async () => {
    api.getEntryList.mockRejectedValue(new WorkshopDataError('request-failed', 'Couldn’t load'));
    renderWorkspace();

    openTavernImport();
    await chooseTavernJson(importedLore);
    fireEvent.click(screen.getByRole('button', { name: t('tavernimport.confirmAppendOne') }));

    await waitFor(() => expect(screen.getByRole('alert', { name: t('entryworkspace.importResults') }))
      .toHaveTextContent(t('entryworkspace.theImportWasSubmittedButTheEntryListCould')));
    expect(api.importEntries).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert', { name: t('compactStateCopy.reloadRequired') })).toBeInTheDocument();
    expect(entrySelectionButton('A')).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: t('entryworkspace.importTavernJson') })).not.toBeInTheDocument();
  });

  it('freezes click ordering while create reloads the structurally changed collection', async () => {
    const createResult = deferred<{
      revision: number;
      changed: boolean;
      entryId: string;
    }>();
    api.createEntry.mockReturnValue(createResult.promise);
    api.getEntryList.mockResolvedValue(entryList(2, [
      ...initialEntries.slice(0, 3),
      { entryId: newEntryId, type: 'worldbook', operation: 'add', localId: 3, label: 'New', order: 3 },
      ...initialEntries.slice(3),
    ]));
    api.getEntry.mockResolvedValue(entryReadModel(newEntryId, 'New', 2));
    renderWorkspace();

    createWorldbookEntry('New');
    await waitForInAct(() => expect(grip('A')).toBeDisabled());

    moveDown('A');
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['A', 'B', 'C']);

    await act(async () => {
      createResult.resolve({ revision: 2, changed: true, entryId: newEntryId });
      await createResult.promise;
    });
    await vi.waitFor(() => expect(displayedEntryLabels().slice(0, 4)).toEqual([
      'A',
      'B',
      'C',
      'New',
    ]));
    await clock.advance(10_000);
    expect(api.reorderEntries).not.toHaveBeenCalled();
  });

  it('flushes ordering before delete and focuses the next entry of the reloaded list', async () => {
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, entriesWithout(entryA)));
    renderWorkspace({ initialEntry: worldbookA() });

    moveDown('A');
    confirmEntryDeletion();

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
    api.getEntryList.mockResolvedValue(entryList(2, entriesWithout(entryA)));
    renderWorkspace({
      initialEntry: worldbookA(),
      editor: editorReadModel(),
    });
    fireEvent.change(search(), { target: { value: 'C' } });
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
    const deleteResult = deferred<{ revision: number; changed: boolean }>();
    api.deleteEntry.mockReturnValue(deleteResult.promise);
    api.getEntryList.mockResolvedValue(entryList(2, entriesWithout(entryA)));
    renderWorkspace({ initialEntry: worldbookA() });

    confirmEntryDeletion();
    await waitForInAct(() => expect(api.deleteEntry).toHaveBeenCalledTimes(1));

    const dragHandle = grip('A', true);
    expect(dragHandle).toBeDisabled();
    fireEvent.keyDown(dragHandle, { code: 'Space', key: ' ' });
    fireEvent.keyDown(dragHandle, { code: 'ArrowDown', key: 'ArrowDown' });
    fireEvent.keyDown(dragHandle, { code: 'Space', key: ' ' });
    fireEvent.pointerDown(dragHandle, { clientX: 1, clientY: 1, pointerId: 1 });
    fireEvent.pointerMove(dragHandle, { clientX: 1, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(dragHandle, { clientX: 1, clientY: 20, pointerId: 1 });
    // The deletion dialog stays open, and modal, until the delete settles.
    expect(displayedEntryLabels({ hidden: true }).slice(0, 3)).toEqual(['A', 'B', 'C']);

    await act(async () => {
      deleteResult.resolve({ revision: 2, changed: true });
      await deleteResult.promise;
    });
    await waitForInAct(() => {
      expect(displayedEntryLabels().slice(0, 2)).toEqual(['B', 'C']);
    });
    await clock.advance(10_000);
    expect(api.reorderEntries).not.toHaveBeenCalled();
  });
});

function SaveEntryButton() {
  const coordinator = useDraftCoordinator();
  return <button type="button" onClick={() => void coordinator.flush(`entry:${entryB}`)}>保存角色</button>;
}

function renderSingleCharacter(editable = true) {
  const initial = characterB('小雪');
  return render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <DraftEditorProvider draftId={draftId} revision={initial.revision}>
          <AuthoringIssuesProvider editor={editorReadModel()}>
            <TooltipProvider>
            <EntryEditor
              assets={[]}
              editable={editable}
              focusPointer={null}
              initial={initial}
              onUploadImage={async () => portraitAssetId}
              textPosition={null}
              variant="single_character"
            />
            </TooltipProvider>
            <SaveEntryButton />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </SWRConfig>
    </clock.Provider>,
  );
}

describe('EntryEditor single character', () => {
  const characterName = () => screen.getByRole('textbox', { name: t('fields.name') });
  const primaryKeywords = () => screen.getByRole('textbox', { name: t('fields.addPrimaryKeyword') });
  const content = () => screen.getByRole('textbox', { name: t('fields.content') });
  const addImage = () => screen.getByRole('button', { name: t('fields.addImage') });

  it('saves character details and encounter eligibility through the quick editor', async () => {
    const user = userEvent.setup();
    renderSingleCharacter();

    await user.clear(characterName());
    await user.type(characterName(), '白露');
    await user.tab();
    await user.type(primaryKeywords(), '旅人{Enter}');
    await user.click(content());
    await user.paste('她是一位远行的旅人。');
    await user.click(screen.getByRole('switch', { name: t('fields.automaticEncounters') }));
    await user.click(screen.getByRole('button', { name: t('fields.mvuScope.plot') }));
    await user.click(screen.getByRole('button', { name: '保存角色' }));

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      draftId,
      entryId: entryB,
      entry: expect.objectContaining({
        type: 'character',
        content: expect.objectContaining({
          displayName: '白露',
          injection: { automaticEncounters: false },
          mvuScope: 'plot',
          worldbook: expect.objectContaining({
            keys: expect.arrayContaining(['白露', '旅人']),
            content: '她是一位远行的旅人。',
          }),
        }),
      }),
    })));
  });

  it.each([
    ['entry ID', () => screen.queryByRole('button', { name: t('head.copyEntryId') })],
    ['entry menu', () => screen.queryByRole('button', { name: /^More actions for /u })],
    ['secondary keywords', () => screen.queryByRole('textbox', { name: t('fields.addSecondaryKeyword') })],
    ['entry note', () => screen.queryByRole('textbox', { name: t('fields.nameNote') })],
    ['activation', () => screen.queryByRole('group', { name: t('fields.activation') })],
    ['insertion position', () => screen.queryByRole('combobox', { name: t('fields.position') })],
    ['inclusion group', () => screen.queryByRole('heading', { name: t('fields.inclusionGroup') })],
    ['advanced settings', () => screen.queryByText(t('fields.advanced'))],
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
    expect(screen.getByRole('button', { name: t('fields.mvuScope.plot') })).toBeDisabled();
    expect(content()).toHaveAttribute('aria-readonly', 'true');
    expect(addImage()).toBeDisabled();
  });
});

describe('EntryWorkspace Tavern Helper scripts', () => {
  const scriptId = 'entry_019f7920-0000-7000-8000-000000000008';
  const scriptSummary = {
    entryId: scriptId, type: 'script', operation: 'add', localId: null, label: 'Round counter', order: 0,
  } as const;
  const scriptList = (revision = 1) => entryList(revision, [...initialEntries, scriptSummary]);
  const scriptBlobId = `sha256:${'cd'.repeat(32)}`;
  function scriptReadModel(revision = 1, overrides: Partial<{ name: string; enabled: boolean; blobId: string }> = {}) {
    return {
      draftId,
      revision,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entryId: scriptId,
      entry: {
        type: 'script',
        operation: 'add',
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
  /** Opens the regex and script file import from the New entry popover. */
  const openResourceImport = (composer = openComposer()) => fireEvent.click(within(composer).getByRole('button', {
    name: new RegExp(`^${escapeRegExp(t('browser.importResource'))}`, 'u'),
  }));
  const renderOpenScript = (options: Parameters<typeof renderWorkspace>[0] = {}) =>
    renderWorkspace({ initialList: scriptList(), initialEntry: scriptReadModel(), ...options });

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
  ] as const)('%s the script type while script editing is %s', (_outcome, _availability, scriptEditingEnabled) => {
    renderWorkspace({ scriptEditingEnabled });
    fireEvent.pointerDown(typeFilterButton(), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    const option = screen.queryByRole('menuitemradio', { name: entryTypeLabel('script', 'en') });
    if (scriptEditingEnabled) expect(option).toBeInTheDocument();
    else expect(option).not.toBeInTheDocument();
  });

  it('keeps the entry search and type filter when the section remounts after a section switch', () => {
    const { unmount } = renderWorkspace();
    fireEvent.change(search(), { target: { value: 'Regex' } });
    filterByType('Regex');
    unmount();

    renderWorkspace();
    expect(search()).toHaveValue('Regex');
    expect(typeFilterButton()).toHaveAccessibleName(t('browser.typeIs', { value1: 'Regex' }));
  });

  it('keeps the type filter inside the search field, on the toolbar row with Select and New', () => {
    renderWorkspace();

    const field = search().closest('.c-search')!;
    expect(field).toContainElement(typeFilterButton());
    expect(field.parentElement).toContainElement(bulkSelection());
    expect(field.parentElement).toContainElement(newButton());
  });

  it('opens the change picker from the New entry popover', async () => {
    renderWorkspace();

    fireEvent.click(within(openComposer()).getByRole('button', { name: new RegExp(`^${escapeRegExp(t('entryworkspace.replaceExisting'))}`, 'u') }));

    const picker = await screen.findByRole('dialog', { name: t('entryworkspace.replaceExisting') });
    expect(screen.queryByRole('dialog', { name: t('browser.newEntry') })).not.toBeInTheDocument();
    // The package search settles: this test's directory has no packages.
    expect(await within(picker).findByText(t('replacementpicker.noOwners'))).toBeInTheDocument();
  });

  it('keeps the page and says so when a dialog could not be loaded, and opens it on the next try', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('./TavernJsonImportDialog', () => { throw new TypeError('Failed to fetch dynamically imported module'); });
    renderWorkspace({ initialEntry: worldbookA() });
    openTavernImport();
    const workspace = screen.getByRole('region', { name: t('entryworkspace.contentEntries') });
    expect(await within(workspace).findByRole('alert')).toHaveTextContent(t('pagepart.couldNotLoad'));
    expect(nameField()).toBeInTheDocument();
    expect(reported).toHaveBeenCalledOnce();
    reported.mockRestore();

    vi.doUnmock('./TavernJsonImportDialog');
    openTavernImport();
    expect(await screen.findByRole('dialog', { name: t('entryworkspace.importTavernJson') })).toBeInTheDocument();
    expect(within(workspace).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('creates entries by name only for the field-edited kinds; scripts come from a file', async () => {
    renderWorkspace({ scriptEditingEnabled: true });

    const composer = openComposer();
    const types = within(composer).getByRole('group', { name: t('entryworkspace.newEntryType') });
    expect(within(types).getAllByRole('button').map((button) => button.textContent))
      .toEqual([entryTypeLabel('worldbook', 'en'), entryTypeLabel('character', 'en')]);
    openResourceImport(composer);

    expect(await screen.findByText(t('tavernimport.stepSource'))).toBeInTheDocument();
  });

  it('creates a script only from an uploaded file, attached by the import after its upload', async () => {
    const user = userEvent.setup();
    const intentId = '019f7920-0000-7000-8000-000000000020';
    api.prepareEntryContent.mockResolvedValue(preparedScript(intentId));
    api.importEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(scriptList(2));
    renderWorkspace({ scriptEditingEnabled: true });

    openResourceImport();
    await appendTavernImport(user, exportedScript);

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
    renderOpenScript({ scriptEditingEnabled: true });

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
    renderOpenScript({ scriptEditingEnabled: true });

    expect(within(screen.getByRole('article', { name: 'Round counter' })).getAllByRole('textbox')).toEqual([scriptName()]);
  });

  it('replaces a script resource and reloads the entry with its identity unchanged', async () => {
    const user = userEvent.setup();
    const intentId = '019f7920-0000-7000-8000-000000000021';
    const replacedBlobId = `sha256:${'ef'.repeat(32)}`;
    api.prepareEntryContent.mockResolvedValue(preparedScript(intentId));
    api.attachEntryContent.mockResolvedValue({ draftId, entryId: scriptId, revision: 2, status: 'attached' });
    api.getEntry.mockResolvedValue(scriptReadModel(2, { blobId: replacedBlobId }));
    renderOpenScript({ scriptEditingEnabled: true });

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

      expect(scriptName()).toBeDisabled();
      expect(screen.getByRole('button', { name: t('resourceentry.chooseReplacementFile') })).toBeDisabled();
    });

    it('locks the script order', () => {
      renderReadOnlyScripts();

      expect(grip('Round counter')).toBeDisabled();
      expect(grip('Status bar')).toBeDisabled();
    });
  });

  it('deletes a read-only script after saving pending order changes', async () => {
    const orderSave = deferred<{ revision: number; changed: boolean }>();
    api.reorderEntries.mockReturnValue(orderSave.promise);
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3));
    renderOpenScript();

    expect(screen.getByRole('button', { name: scriptRowName('Round counter') })).toBeInTheDocument();
    moveDown('A');
    const confirm = confirmEntryDeletion();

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
    renderOpenScript({ editable: false });

    expect(within(openEntryMenu()).getByRole('menuitem', { name: t('head.delete') })).toHaveAttribute('aria-disabled', 'true');
  });

  it('does not delete a script if pending order changes cannot be saved', async () => {
    api.reorderEntries.mockRejectedValue(new DraftMutationRequestError('Save unavailable'));
    renderOpenScript();

    moveDown('A');
    confirmEntryDeletion();

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: t('entryeditor.deleteEntry') })).toBeEnabled());
    expect(api.deleteEntry).not.toHaveBeenCalled();
  });
});
