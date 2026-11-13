/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  type WorkshopAuthoringEditorRelationsV1,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftCoordinator,
  useDraftCoordinatorSnapshot,
} from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { EntryWorkspace } from './EntryWorkspace';
import { EntryEditor } from './EntryEditor';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

const api = vi.hoisted(() => ({
  authoringIssues: [] as Array<{
    id: string;
    locator: {
      area: 'entries';
      pointer: string;
      target: { kind: 'entry'; entryId: string };
    };
    message: string;
    severity: 'error';
  }>,
  convertEntry: vi.fn(),
  createEntry: vi.fn(),
  deleteEntry: vi.fn(),
  deleteEntries: vi.fn(),
  disableEntryRecursion: vi.fn(),
  draftAssetPreviewPath: vi.fn((target: {
    draftId: string;
    assetId: string;
    contentVersion: string;
  }) => (
    `/workshop/api/drafts/${target.draftId}/assets/${target.assetId}/preview/${target.contentVersion}`
  )),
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
vi.mock('../../api/asset-preview', () => ({
  draftAssetPreviewPath: api.draftAssetPreviewPath,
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
vi.mock('../AuthoringIssues', () => ({
  useAuthoringFieldIssues: () => api.authoringIssues,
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

function preparePortraitUpload() {
  const asset = {
    assetId: portraitAssetId,
    label: '条目图片',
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

function CoordinatorProbe() {
  const snapshot = useDraftCoordinatorSnapshot();
  const entries = snapshot.sections.entries;
  return (
    <output
      data-testid="coordinator"
      data-blocked={String(snapshot.blocked)}
      data-state={entries?.state ?? 'unregistered'}
    />
  );
}

function renderWorkspace(options: Readonly<{
  editable?: boolean;
  editor?: WorkshopAuthoringEditorReadModelV1;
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
        <EntryWorkspace
          assets={{ draftId, revision: initialList.revision, assets: [] }}
          editable={options.editable ?? true}
          initialEntry={options.initialEntry ?? null}
          initialList={initialList}
        />
        <CoordinatorProbe />
        <AutosaveStatus compact />
        {options.onNavigate ? (
          <a href={`/workshop/drafts/${draftId}/basic`} onClick={options.onNavigate}>
            {"Basic information"}</a>
        ) : null}
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

function displayedEntryLabels(): readonly string[] {
  const group = screen.getByRole('region', { name: "Worldbook and character order" });
  return within(group).getAllByRole('button', { name: /^(Worldbook|Character)/ui })
    .map((button) => button.textContent?.replace(/^(Worldbook|Character)/u, '').trim() ?? '');
}

function entrySelectionButton(label: string): HTMLButtonElement {
  return screen.getByRole('button', { name: new RegExp(`^(Worldbook|Character)\\s*${label}$`, 'u') });
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  api.authoringIssues = [];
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
  it('selects only visible entries and clears selection when filters change', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    const selectAll = screen.getByRole('checkbox', { name: "Select all current results" });
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    expect(selectAll).toBePartiallyChecked();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: "Delete selected (5)" })).toBeEnabled();

    await user.selectOptions(screen.getByRole('combobox', { name: "Filter entry types" }), 'regex');
    expect(screen.getByRole('button', { name: "Delete selected (0)" })).toBeDisabled();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: "Delete selected (2)" })).toBeEnabled();
    await user.type(screen.getByRole('textbox', { name: "Search entries" }), 'Regex A');
    expect(screen.getByRole('button', { name: "Delete selected (0)" })).toBeDisabled();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: "Delete selected (1)" })).toBeEnabled();
    await user.clear(screen.getByRole('textbox', { name: "Search entries" }));
    expect(selectAll).not.toBeChecked();
  });

  it('keeps selection on cancelled confirmation and restores focus on exit', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    const remove = screen.getByRole('button', { name: "Delete selected (1)" });
    await user.click(remove);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Cancel" }));
    await waitFor(() => expect(remove).toHaveFocus());
    expect(screen.getByRole('checkbox', { name: "Select A" })).toBeChecked();
    expect(api.deleteEntries).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: "Exit bulk selection" }));
    await waitFor(() => expect(screen.getByRole('button', { name: "Bulk selection" })).toHaveFocus());
    expect(screen.getByRole('button', { name: "Move A down" })).toBeEnabled();
  });

  it('saves the current entry and ordering before deleting multiple entries once', async () => {
    const user = userEvent.setup();
    const remaining = initialEntries.filter(({ entryId }) => entryId !== entryA && entryId !== regexA);
    api.getEntryList.mockResolvedValue(entryList(4, remaining));
    api.updateEntry.mockResolvedValue({ revision: 2, changed: true });
    api.reorderEntries.mockResolvedValue({ revision: 3, changed: true });
    api.deleteEntries.mockResolvedValue({ revision: 4, changed: true });
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.change(screen.getByRole('textbox', { name: "Worldbook name" }), { target: { value: 'Changed A' } });
    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    expect(screen.queryByRole('textbox', { name: "Worldbook name" })).not.toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.has('entry')).toBe(false);
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    await user.click(screen.getByRole('checkbox', { name: "Select Regex A" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (2)" }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete entries (2)" }));

    await waitFor(() => expect(screen.getByRole('status', { name: "Entry action results" })).toHaveTextContent("Deleted 2 entries"));
    expect(api.deleteEntries).toHaveBeenCalledExactlyOnceWith({ draftId, expectedRevision: 3, entryIds: [entryA, regexA] });
    expect(screen.queryByRole('button', { name: /^WorldbookA$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /WorldbookC/i })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: "Bulk selection" })).toHaveFocus());
  });

  it('locks collection controls until the mutation and reload finish', async () => {
    const user = userEvent.setup();
    const response = deferred<{ revision: number; changed: boolean }>();
    api.deleteEntries.mockReturnValue(response.promise);
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (1)" }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: "Delete entries (1)" }));
    expect(within(dialog).getByRole('button', { name: "Delete entries (1)" })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: "Search entries", hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Exit bulk selection", hidden: true })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => response.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('retains selection and displays a failed deletion before allowing retry', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValueOnce(new Error('删除服务暂时不可用'));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (1)" }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete entries (1)" }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes("The selected entries could not be deleted"))).toBe(true);
    expect(screen.getByRole('checkbox', { name: "Select A" })).toBeChecked();
    expect(screen.getByRole('button', { name: "Delete selected (1)" })).toBeEnabled();
  });

  it('reports a committed deletion whose reload fails and blocks further writes', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockRejectedValue(new Error('列表不可用'));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (1)" }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete entries (1)" }));
    await waitFor(() => expect(screen.getByRole('alert', { name: "Entry action results" })).toHaveTextContent("Entries deleted"));
    expect(screen.getByRole('alert', { name: "Entry action results" })).toHaveTextContent("Reload");
    expect(screen.getByRole('button', { name: "Bulk selection" })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: "New entry name" })).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('does not offer deletion for read-only drafts', () => {
    renderWorkspace({ editable: false });
    expect(screen.getByRole('button', { name: "Bulk selection" })).toBeDisabled();
  });

  it('keeps the current editor open if its pending changes cannot be saved', async () => {
    const user = userEvent.setup();
    api.updateEntry.mockRejectedValue(new Error('Save unavailable'));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.change(screen.getByRole('textbox', { name: "Worldbook name" }), { target: { value: '未保存内容' } });
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    expect(screen.getByRole('textbox', { name: "Worldbook name" })).toHaveValue("未保存内容");
    expect(screen.queryByRole('checkbox', { name: "Select all current results" })).not.toBeInTheDocument();
    expect(api.deleteEntries).not.toHaveBeenCalled();
  });

  it('requires a reload after a revision conflict without retrying the deletion', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValue(new DraftRevisionConflictError());
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select A" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (1)" }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete entries (1)" }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: "Select A" })).toBeChecked();
    expect(screen.getByRole('button', { name: "Delete selected (1)" })).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('returns to an accessible empty list after deleting the final entries', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(entryList(2, []));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: "Bulk selection" }));
    await user.click(screen.getByRole('checkbox', { name: "Select all current results" }));
    await user.click(screen.getByRole('button', { name: "Delete selected (5)" }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete entries (5)" }));
    await screen.findByText("No matching entries.");
    expect(screen.getByRole('button', { name: "Bulk selection" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('complementary')).toHaveFocus());
    expect(screen.getByRole('textbox', { name: "New entry name" })).toBeEnabled();
  });
});

describe('EntryWorkspace ordering coordination', () => {
  it('guides enabled characters only after confirming the missing dependency', async () => {
    const user = userEvent.setup();
    const response = deferred<WorkshopAuthoringEditorRelationsV1>();
    api.getRelationsSection.mockReturnValue(response.promise);
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });

    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();
    await act(async () => response.resolve({ draftId, revision: 1, dependencies: {}, conflicts: {} }));
    expect(await screen.findByRole('link', { name: "Set character pool dependency" })).toHaveAttribute(
      'href',
      `/workshop/drafts/${draftId}/relations`,
    );

    await user.click(screen.getByRole('switch', { name: "Enable entry" }));

    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();
  });

  it('does not apply editable-draft dependency advice to a read-only character', () => {
    renderWorkspace({ editable: false, initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();
  });

  it('keeps character naming guidance inside the accessible help hint', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });

    const help = screen.getByRole('button', { name: "View help for Character name" });
    act(() => {
      help.focus();
    });
    const guidance = await screen.findByRole('tooltip');
    expect(guidance).toHaveTextContent(/primary keyword/);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(help).toHaveFocus();
  });

  it('returns from content preview and focuses source when its issue is selected', async () => {
    api.authoringIssues = [{
      id: 'entry-content-invalid',
      locator: {
        area: 'entries',
        pointer: '/content/worldbook/content',
        target: { kind: 'entry', entryId: entryA },
      },
      message: '正文资源引用无效',
      severity: 'error',
    }];
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.click(screen.getByRole('button', { name: "Preview" }));
    await screen.findByLabelText("Injected content Markdown preview");

    fireEvent.click(screen.getByRole('button', { name: '正文资源引用无效' }));

    const source = await screen.findByLabelText("Injected content");
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByRole('button', { name: "Source" })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps real keyboard input and validates the field after blur', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    const editor = screen.getByRole('article', { name: 'A' });
    const displayName = screen.getByRole('textbox', { name: "Worldbook name" });
    await user.type(displayName, ' ');

    expect(displayName).toHaveValue('A ');
    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();

    await user.tab();

    expect(within(editor).getByRole('status')).toBeInTheDocument();
  });

  it.each([
    ['Worldbook name', () => entryReadModel(entryA, 'A', 1)],
    ['Character name', () => characterEntryReadModel(entryB, 'B', 1)],
  ] as const)('leaves an unchanged %s saved after blur', async (label, fixture) => {
    vi.useFakeTimers();
    renderWorkspace({ initialEntry: fixture() });

    const name = screen.getByRole('textbox', { name: label });
    fireEvent.focus(name);
    fireEvent.blur(name);

    expect(screen.queryByRole('button', { name: 'Save changes now' })).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(api.updateEntry).not.toHaveBeenCalled();
  });

  it('keeps unsaved selected content while searching and filtering the entry browser', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const name = screen.getByRole('textbox', { name: 'Worldbook name' });
    await user.type(name, ' edited');

    const search = screen.getByRole('textbox', { name: 'Search entries' });
    await user.type(search, 'Regex A');
    expect(search).toHaveFocus();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter entry types' }), 'regex');
    expect(name).toHaveValue('A edited');
    expect(screen.getByRole('article', { name: 'A edited' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes now' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entryId: entryA,
      entry: expect.objectContaining({ content: expect.objectContaining({ displayName: 'A edited' }) }),
    })));
  });

  it('updates the selected row issue indicator when the current entry changes', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    renderWorkspace({ initialEntry: model });

    const row = within(screen.getByRole('region', { name: "Worldbook and character order" }))
      .getByRole('button', { name: /^Worldbook/ui, pressed: true });
    expect(within(row).getByRole('img', { name: /pending issues/ui })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Disable recursion" }));

    expect(within(row).queryByRole('img', { name: /pending issues/ui })).not.toBeInTheDocument();
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows current entry JSON only while the read-only data view is open', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const summary = screen.getByText(/View entry data/ui);
    expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument();

    await user.click(summary);
    expect(await screen.findByText(/"displayName": "A"/u)).toBeInTheDocument();
    await user.click(summary);
    await waitFor(() => expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument());

    await user.type(screen.getByRole('textbox', { name: "Worldbook name" }), ' edited');
    await user.click(summary);

    expect(await screen.findByText(/"displayName": "A edited"/u)).toBeInTheDocument();
  });

  it('renders a non-blocking warning when an entry has recursive activation enabled and focuses the setting on click', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    renderWorkspace({ initialEntry: model });

    const editor = screen.getByRole('article', { name: 'A' });
    const notice = within(editor).getByRole('status');
    expect(notice).toHaveTextContent(/recursi/i);

    const issueLink = within(notice).getByRole('button', { name: /activation/i });
    await user.click(issueLink);

    const preventRecursionCheckbox = screen.getByRole('checkbox', { name: "Stop scanning after activation" });
    expect(preventRecursionCheckbox).toHaveFocus();
  });

  it('closes recursion activation for the current entry from the warning action', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    renderWorkspace({ initialEntry: model });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: "Disable recursion" }));

    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: "Stop scanning after activation" })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: "Do not scan this entry's content" })).toBeChecked();

    await user.click(screen.getByRole('button', { name: "Save changes now" }));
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

  it('closes recursion activation for every entry and refreshes the open entry', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    const closedModel = structuredClone(model);
    if (closedModel.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    closedModel.entry.content.worldbook.extensions.prevent_recursion = true;
    closedModel.revision = 3;
    api.getEntry.mockResolvedValue(closedModel);
    api.disableEntryRecursion.mockResolvedValue({ revision: 3, changed: true });
    renderWorkspace({ initialEntry: model });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: "Disable recursion for all entries" }));

    await waitFor(() => expect(api.disableEntryRecursion).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
    }));
    await waitFor(() => expect(api.getEntry).toHaveBeenCalledWith(draftId, entryA));
    await waitFor(() => expect(within(editor).queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: "Stop scanning after activation" })).toBeChecked();
  });

  it('focuses invalid character naming feedback and clears it after correction', async () => {
    const invalidName = '雪_夜';
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    const displayName = screen.getByRole('textbox', { name: "Character name" });

    await user.clear(displayName);
    await user.type(displayName, invalidName);
    await user.tab();

    const issue = screen.getByRole('button', { name: /Character name.*colon/i });
    await user.click(issue);
    expect(displayName).toHaveFocus();
    expect(displayName).toHaveValue(invalidName);

    await user.clear(displayName);
    await user.type(displayName, '艾琳·夜风');
    await user.tab();

    expect(screen.queryByRole('button', { name: /Character name.*colon/i })).not.toBeInTheDocument();
    expect(displayName).toHaveValue('艾琳·夜风');
  });

  it('defaults only the completed current name into primary keys and saves it once', async () => {
    const model = characterEntryReadModel(entryB, '雪', 1);
    if (model.entry.type !== 'character') throw new Error('Expected character fixture');
    model.entry.content.worldbook.keys = ['雪', '艾', '别名'];
    model.entry.content.worldbook.secondary_keys = ['冬季'];
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: model });
    const name = screen.getByRole('textbox', { name: "Character name" });

    await user.clear(name);
    await user.type(name, '艾琳');
    // The intermediate name matches an unrelated key; typing must not remove it.
    expect(screen.getByRole('button', { name: "Delete Keyword 艾" })).toBeInTheDocument();
    await user.tab();

    expect(screen.getByRole('button', { name: "Delete Keyword 雪" })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Delete Keyword 艾琳" })).toHaveLength(1);
    expect(screen.getByRole('button', { name: "Delete Keyword 艾" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Save changes now" }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          displayName: '艾琳',
          worldbook: expect.objectContaining({ keys: ['雪', '艾', '别名', '艾琳'], secondary_keys: ['冬季'] }),
        }),
      }),
    })));

    // It is a default, not a locked keyword or a new save-time invariant.
    await user.click(screen.getByRole('button', { name: "Delete Keyword 艾琳" }));
    expect(screen.queryByRole('button', { name: "Delete Keyword 艾琳" })).not.toBeInTheDocument();
  });

  it('adds a missing name after editing a legacy character without writing on open', async () => {
    const model = characterEntryReadModel(entryB, '雪', 1);
    if (model.entry.type !== 'character') throw new Error('Expected character fixture');
    model.entry.content.worldbook.keys = ['冬季'];
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: model });
    expect(screen.queryByRole('button', { name: "Save changes now" })).not.toBeInTheDocument();
    const name = screen.getByRole('textbox', { name: "Character name" });

    await user.click(name);
    await user.tab();

    expect(screen.getByRole('button', { name: "Delete Keyword 雪" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Delete Keyword 冬季" })).toBeInTheDocument();
  });

  it('does not create name keys when renaming a normal worldbook', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const name = screen.getByRole('textbox', { name: "Worldbook name" });
    await user.clear(name);
    await user.type(name, '普通世界书');
    await user.tab();
    expect(screen.queryByRole('button', { name: /Delete Keyword/i })).not.toBeInTheDocument();
  });

  it('converts a Character directly because both entity kinds share the complete content shape', async () => {
    api.getEntryList.mockResolvedValue(entryList(2, initialEntries.map((item) => (
      item.type === 'character' ? { ...item, type: 'worldbook' as const } : item
    ))));
    api.getEntry.mockResolvedValue(entryReadModel(entryB, 'B', 2));
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    fireEvent.click(screen.getByRole('button', { name: "Convert to worldbook" }));

    await waitFor(() => expect(api.convertEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryB,
      expectedRevision: 1,
      targetType: 'worldbook',
    }));
  });

  it('converts a Worldbook to Character through the same discriminant-only command', async () => {
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(screen.getByRole('button', { name: "Convert to character" }));

    await waitFor(() => expect(api.convertEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryA,
      expectedRevision: 1,
      targetType: 'character',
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

    fireEvent.click(screen.getByRole('button', { name: "Back" }));
    await waitFor(() => expect(entryButton).toHaveFocus());
    expect(entryButton).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    ['worldbook', () => entryReadModel(entryA, 'A', 1)],
    ['character', () => characterEntryReadModel(entryB, 'B', 1)],
  ] as const)('edits image theme, tags, and comment for a %s entry', async (_kind, fixture) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: fixture() });

    await user.click(screen.getByRole('button', { name: "Add entry image" }));
    await user.click(await screen.findByRole('option', { name: "No image" }));

    expect(screen.getByRole('button', { name: "Entry image 1" })).toBeInTheDocument();
    const theme = screen.getByRole('textbox', { name: "Theme" });
    const tags = screen.getByRole('textbox', { name: "Tags" });
    const comment = screen.getByRole('textbox', { name: "Note (optional)" });
    expect(theme).toHaveValue('default');

    await user.clear(theme);
    await user.type(theme, 'night');
    await user.type(comment, 'Night scene');
    await user.type(tags, 'snow');
    await user.keyboard('{Enter}');

    expect(theme).toHaveValue('night');
    expect(comment).toHaveValue('Night scene');
    expect(tags).toHaveValue('');

    await user.click(screen.getByRole('button', { name: "Save changes now" }));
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

    fireEvent.click(screen.getByRole('button', { name: "Add entry image" }));
    expect(screen.getByRole('button', { name: "Select entry image" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Upload" })).toBeDisabled();

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: "Select entry image" }), {
      dataTransfer: { files: [file] },
    });
    expect(screen.getByText('portrait.png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Upload" }));

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith({
      file,
      draftId,
      expectedRevision: 1,
      operation: {
        kind: 'create',
        label: "Entry images",
        path: expect.stringMatching(/^assets\/image-[0-9a-f-]+\.webp$/u),
      },
      onProgress: expect.any(Function),
    }));
    await waitFor(() => expect(screen.queryByRole('button', { name: "Select entry image" })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: "Entry image 1" })).toBeInTheDocument();
  });

  it('immediately saves the first image dropped on an empty entry', async () => {
    preparePortraitUpload();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: "Add entry image" }), {
      dataTransfer: { files: [file] },
    });

    expect(await screen.findByRole('button', { name: "Entry image 1" })).toBeInTheDocument();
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
    fireEvent.drop(screen.getByRole('button', { name: "Add entry image" }), {
      dataTransfer: { files: [file] },
    });

    expect(await screen.findByRole('button', { name: "Entry image 1" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: "Save failed; click to retry" }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: "Save failed; click to retry" })).not.toBeInTheDocument();
  });

  it('persists image order and deletion through the shared entry controller', async () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: "Move image 1 down" }));

    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));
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

    api.updateEntry.mockClear();
    // Moving an image down follows its new position; return to page one before deletion.
    fireEvent.click(screen.getByRole('button', { name: "Image 1" }));
    fireEvent.click(screen.getByRole('button', { name: "Delete image 1" }));

    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          images: [expect.objectContaining({ theme: 'day', comment: 'Day scene' })],
        }),
      }),
    })));
  });

  it('paginates entry images through the thumbnail strip', () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    // Render only the current page image card.
    expect(screen.getByRole('textbox', { name: "Theme" })).toHaveValue('day');
    expect(screen.getByRole('button', { name: "Image 1" })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: "Previous image" })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Image 2" }));
    expect(screen.getByRole('textbox', { name: "Theme" })).toHaveValue('night');
    expect(screen.getByRole('button', { name: "Next image" })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Previous image" }));
    expect(screen.getByRole('textbox', { name: "Theme" })).toHaveValue('day');
    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    expect(screen.getByRole('textbox', { name: "Theme" })).toHaveValue('night');
  });

  it('flushes a newly reordered list before replaying an immediate section navigation', async () => {
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });
    renderWorkspace({ onNavigate });

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);

    fireEvent.click(screen.getByRole('link', { name: "Basic information" }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
      scriptOrder: [],
    }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-state', 'clean');
  });

  it('coalesces consecutive worldbook and Regex moves into one latest-value save', async () => {
    vi.useFakeTimers();
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.click(screen.getByRole('button', { name: "Move Regex A down" }));

    expect(api.reorderEntries).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(api.reorderEntries).toHaveBeenCalledTimes(1);
    expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryC, entryA],
      regexOrder: [regexB, regexA],
      scriptOrder: [],
    });
  });

  it('retains the local order and globally blocks later autosaves after a 409', async () => {
    api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError('草稿版本冲突'));
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });
    renderWorkspace({ onNavigate });

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.click(screen.getByRole('link', { name: "Basic information" }));

    await waitFor(() => expect(screen.getByTestId('coordinator')).toHaveAttribute(
      'data-blocked',
      'true',
    ));
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-state', 'conflict');
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);
    expect(api.reorderEntries).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'C', 'A']);
    expect(api.reorderEntries).toHaveBeenCalledTimes(1);
  });

  it('flushes ordering before create and reloads the combined entry section afterward', async () => {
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

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.change(screen.getByRole('textbox', { name: "New entry name" }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Create" }));

    await waitFor(() => expect(api.createEntry).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 2,
      type: 'worldbook',
      label: 'New',
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
      scriptOrder: [],
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.getEntry).toHaveBeenCalledWith(draftId, newEntryId));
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

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.click(screen.getByRole('button', { name: "Import Tavern JSON" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify({
          entries: { 7: { uid: 7, comment: 'Imported lore', content: 'Snow lore' } },
        }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    fireEvent.click(screen.getByRole('button', { name: "Preview conversion results" }));
    fireEvent.click(screen.getByRole('button', { name: "Continue replacement" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "Replace existing entries?" }))
      .getByRole('button', { name: "Confirm replacement" }));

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
    expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
      scriptOrder: [],
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('article', { name: 'A' }))
      .not.toBeInTheDocument());
    expect(screen.getByRole('status', { name: "Import results" }))
      .toHaveTextContent('Replaced and imported 1 entries');
  });

  it('shows a later ordering failure instead of an earlier successful import', async () => {
    const user = userEvent.setup();
    api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError());
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: "Import Tavern JSON" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify({
          entries: { 7: { uid: 7, comment: 'Imported lore', content: 'Snow lore' } },
        }),
      },
    });
    await user.click(screen.getByRole('button', { name: "Preview conversion results" }));
    await user.click(screen.getByRole('button', { name: "Append (1)" }));
    expect(await screen.findByRole('status', { name: "Import results" })).toHaveTextContent('Appended');

    await user.click(screen.getByRole('button', { name: "Move A down" }));
    await user.click(screen.getByRole('button', { name: "Save changes now" }));

    const workspace = screen.getByRole('region', { name: "Content entries" });
    const error = await within(workspace).findByRole('alert');
    expect(error).toHaveTextContent(/updated on another page.*Reload/u);
    expect(error).not.toHaveTextContent('Appended');
    await user.click(within(workspace).getByRole('button', { name: /View .* error/ui }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/updated on another page.*Reload/u);
    await user.keyboard('{Escape}');
  });

  it('reports a committed import separately when its authoritative list refresh fails', async () => {
    api.getEntryList.mockRejectedValue(new Error("Read failed"));
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: "Import Tavern JSON" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Paste Tavern JSON" }), {
      target: {
        value: JSON.stringify({
          entries: { 7: { uid: 7, comment: 'Imported lore', content: 'Snow lore' } },
        }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: "Preview conversion results" }));
    fireEvent.click(screen.getByRole('button', { name: "Append (1)" }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('alert', { name: "Import results" }))
      .toHaveTextContent('Import submitted'));
    expect(screen.getByRole('alert', { name: "Import results" }))
      .toHaveTextContent('Reload the draft before editing');
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-blocked', 'true');
    expect(entrySelectionButton('A')).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: "Import Tavern JSON" })).not.toBeInTheDocument();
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

    fireEvent.change(screen.getByRole('textbox', { name: "New entry name" }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Create" }));
    await act(async () => {
      await Promise.resolve();
    });

    const moveButton = screen.getByRole('button', { name: "Move A down" });
    expect(moveButton).toBeDisabled();
    fireEvent.click(moveButton);
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['A', 'B', 'C']);

    await act(async () => {
      createResult.resolve({ revision: 2, changed: true, entryId: newEntryId });
      await createResult.promise;
      await Promise.resolve();
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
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

  it('flushes ordering before delete and reloads the combined entry section afterward', async () => {
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, [
      initialEntries[1]!,
      initialEntries[2]!,
      initialEntries[3]!,
      initialEntries[4]!,
    ]));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(screen.getByRole('button', { name: "Move A down" }));
    fireEvent.click(screen.getByRole('button', { name: "Delete entry" }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: "Delete entry",
    }));

    await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryA,
      expectedRevision: 2,
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
      scriptOrder: [],
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText("Delete entry?")).not.toBeInTheDocument());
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
      editor: {
        package: { packageRecordId: draftId, packageId: 'mod:test', packageType: 'mod', slug: 'test', removedAt: null },
        stage: 'draft',
        draft: { draftId, revision: 1, displayName: 'Entry workspace test', frozen: false, updatedAt: '2026-10-25T00:00:00Z' },
        contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: initialEntries.length, assetCount: 0, styleCount: 0, hasReadme: false },
        baseRelease: null,
        latestRelease: null,
        validation: null,
        submission: null,
        rejection: null,
        publication: null,
        permissions: {
          canEdit: true, canValidate: true, canSubmit: false, canDeletePackage: true,
          canCreateRejectedRevision: false, canCreateNextVersion: false, canViewPrivateAssets: true,
        },
      },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search entries' }), { target: { value: 'C' } });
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

    fireEvent.click(screen.getByRole('button', { name: "Delete entry" }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: "Delete entry",
    }));
    await waitForWithFakeTimers(() => expect(api.deleteEntry).toHaveBeenCalledTimes(1));

    const dragHandle = screen.getByRole('button', { name: "Drag to reorder A", hidden: true });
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
    await waitForWithFakeTimers(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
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
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

describe('EntryEditor single character', () => {
  it('edits name, primary keywords and Markdown with the existing draft save', async () => {
    const user = userEvent.setup();
    renderSingleCharacter();

    const name = screen.getByRole('textbox', { name: "Character name" });
    await user.clear(name);
    await user.type(name, '白露');
    await user.tab();
    expect(screen.getByRole('button', { name: "Delete Keyword 白露" })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: "Primary keywords" }), '旅人{Enter}');
    const content = screen.getByRole('textbox', { name: "Injected content" });
    await user.click(content);
    await user.paste('她是一位远行的旅人。');
    await user.click(screen.getByRole('button', { name: '保存角色' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      draftId,
      entryId: entryB,
      entry: expect.objectContaining({
        type: 'character',
        content: expect.objectContaining({
          displayName: '白露',
          worldbook: expect.objectContaining({
            keys: expect.arrayContaining(['白露', '旅人']),
            content: '她是一位远行的旅人。',
          }),
        }),
      }),
    })));
    expect(screen.getByRole('button', { name: "Add entry image" })).toBeEnabled();
    expect(screen.queryByText(/Entry ID/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Delete entry" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Convert to worldbook" })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: "Secondary keywords" })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: "Entry name / note" })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: "Always active" })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: "Insertion position" })).not.toBeInTheDocument();
    expect(screen.queryByText("Advanced settings")).not.toBeInTheDocument();
    expect(screen.queryByText("View entry data (read-only)")).not.toBeInTheDocument();
  });

  it('keeps character fields and image changes read-only when editing is unavailable', () => {
    renderSingleCharacter(false);
    expect(screen.getByRole('textbox', { name: "Character name" })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: "Primary keywords" })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: "Injected content" })).toHaveAttribute('aria-readonly', 'true');
    expect(screen.getByRole('button', { name: "Add entry image" })).toBeDisabled();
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

  it('lists findings that point into a script body on the script entry', () => {
    api.authoringIssues = [{
      id: 'script-syntax',
      locator: {
        area: 'entries',
        pointer: '/content/content',
        target: { kind: 'entry', entryId: scriptId },
      },
      message: '脚本语法错误',
      severity: 'error',
    }];
    renderWorkspace({ initialEntry: scriptReadModel(), scriptEditingEnabled: true });
    expect(screen.getByText('脚本语法错误')).toBeInTheDocument();
  });

  it('offers script creation and import only while script editing is available', () => {
    const { unmount } = renderWorkspace();
    expect(within(screen.getByRole('combobox', { name: 'New entry type' }))
      .queryByRole('option', { name: 'Script' })).not.toBeInTheDocument();
    unmount();

    renderWorkspace({ scriptEditingEnabled: true });
    expect(within(screen.getByRole('combobox', { name: 'New entry type' }))
      .getByRole('option', { name: 'Script' })).toBeInTheDocument();
  });

  it('keeps the entry search and type filter when the section remounts after a section switch', () => {
    const { unmount } = renderWorkspace();
    fireEvent.change(screen.getByRole('textbox', { name: "Search entries" }), { target: { value: 'Regex' } });
    fireEvent.change(screen.getByRole('combobox', { name: "Filter entry types" }), { target: { value: 'regex' } });
    unmount();

    renderWorkspace();
    expect(screen.getByRole('textbox', { name: "Search entries" })).toHaveValue('Regex');
    expect(screen.getByRole('combobox', { name: "Filter entry types" })).toHaveValue('regex');

  });

  it('creates a script only from an uploaded file, attached by the import after its upload', async () => {
    const user = userEvent.setup();
    const intentId = '019f7920-0000-7000-8000-000000000020';
    api.prepareEntryContent.mockResolvedValue(preparedScript(intentId));
    api.importEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(scriptList(2));
    renderWorkspace({ scriptEditingEnabled: true });

    await user.selectOptions(screen.getByRole('combobox', { name: 'New entry type' }), 'script');
    expect(screen.queryByRole('textbox', { name: 'New entry name' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Import file' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Paste Tavern JSON' }), {
      target: { value: JSON.stringify(exportedScript) },
    });
    await user.click(screen.getByRole('button', { name: 'Preview conversion results' }));
    await user.click(screen.getByRole('button', { name: 'Append (1)' }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledExactlyOnceWith({
      draftId, expectedRevision: 1, mode: 'append', entries: [],
      resourceAttachments: [{ uploadIntentId: intentId, name: 'Round counter', enabled: true, localId: null }],
    }));
    expect(JSON.parse(api.prepareEntryContent.mock.calls[0]![0].nativeJson)).toMatchObject({
      type: 'script', name: 'Round counter', content: 'export const rounds = 0;',
    });
    expect(api.prepareEntryContent).toHaveBeenCalledWith(expect.objectContaining({ draftId, resourceKind: 'script' }));
    expect(api.createEntry).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import Tavern JSON' })).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: /^Script\s*Round counter$/u })).toBeInTheDocument();
  });

  it('saves a script name and default switch as metadata without sending content', async () => {
    const user = userEvent.setup();
    api.updateEntryMetadata.mockResolvedValue({ revision: 2, changed: true });
    renderWorkspace({
      scriptEditingEnabled: true, initialList: scriptList(), initialEntry: scriptReadModel(),
    });

    expect(screen.queryByRole('textbox', { name: 'Code' })).not.toBeInTheDocument();
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Rounds');
    await user.click(screen.getByRole('switch', { name: 'Enabled by default' }));
    await user.click(screen.getByRole('button', { name: 'Save changes now' }));

    await waitFor(() => expect(api.updateEntryMetadata).toHaveBeenLastCalledWith({
      draftId, entryId: scriptId, expectedRevision: expect.any(Number), name: 'Rounds', enabled: true,
    }));
    expect(api.updateEntry).not.toHaveBeenCalled();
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
    await user.upload(screen.getByLabelText('Replace resource'), file);

    await waitFor(() => expect(api.attachEntryContent).toHaveBeenCalledWith({
      prepared: preparedScript(intentId),
      draftId,
      expectedRevision: 1,
      operation: { kind: 'replace', entryId: scriptId },
    }));
    expect(await screen.findByText(replacedBlobId.slice(7, 19))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Round counter');
  });

  it('keeps existing scripts read-only and their order locked while script editing is unavailable', () => {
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

    expect(screen.getByText('Script editing is not available right now. This script is read-only.'))
      .toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose replacement file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Round counter down' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Status bar up' })).toBeDisabled();
    expect(api.updateEntryMetadata).not.toHaveBeenCalled();
    expect(api.reorderEntries).not.toHaveBeenCalled();
  });

  it('deletes a read-only script after saving pending order changes', async () => {
    const orderSave = deferred<{ revision: number; changed: boolean }>();
    api.reorderEntries.mockReturnValue(orderSave.promise);
    api.deleteEntry.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3));
    renderWorkspace({ initialList: scriptList(), initialEntry: scriptReadModel() });

    expect(screen.getByRole('button', { name: /^Script\s*Round counter$/u })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move A down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete entry' }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledTimes(1));
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: /delet/i })).toBeDisabled();

    await act(async () => orderSave.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledExactlyOnceWith({
      draftId, entryId: scriptId, expectedRevision: 2,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Script\s*Round counter$/u })).not.toBeInTheDocument());
  });

  it('does not delete a script when the draft is read-only', () => {
    renderWorkspace({ editable: false, initialList: scriptList(), initialEntry: scriptReadModel() });

    expect(screen.getByRole('button', { name: 'Delete entry' })).toBeDisabled();
  });

  it('does not delete a script if pending order changes cannot be saved', async () => {
    api.reorderEntries.mockRejectedValue(new Error('Save unavailable'));
    renderWorkspace({ initialList: scriptList(), initialEntry: scriptReadModel() });

    fireEvent.click(screen.getByRole('button', { name: 'Move A down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete entry' }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete entry' })).toBeEnabled());
    expect(api.deleteEntry).not.toHaveBeenCalled();
  });
});
