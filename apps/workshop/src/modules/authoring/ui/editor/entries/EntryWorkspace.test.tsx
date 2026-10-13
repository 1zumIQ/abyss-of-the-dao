/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
  type WorkshopAuthoringEditorRelationsV1,
} from '@/modules/authoring/domain';

import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftCoordinator,
  useDraftCoordinatorSnapshot,
} from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { EntryWorkspace } from './EntryWorkspace';
import { EntryEditor } from './EntryEditor';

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
  getEntry: vi.fn(),
  getEntryList: vi.fn(),
  getRelationsSection: vi.fn(),
  importEntries: vi.fn(),
  reorderEntries: vi.fn(),
  updateEntry: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));

vi.mock('../../api/entries', () => api);
vi.mock('../../api/relations', () => ({ getRelationsSection: api.getRelationsSection }));
vi.mock('../../api/assets', () => ({
  getAssets: api.getAssets,
}));
vi.mock('../../api/asset-preview', () => ({
  draftAssetPreviewPath: api.draftAssetPreviewPath,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));
vi.mock('../AuthoringIssues', () => ({
  useAuthoringFieldIssues: () => api.authoringIssues,
}));
vi.mock('./EntryFields', async (importOriginal) => ({
  ...await importOriginal<typeof import('./EntryFields')>(),
  RegexFields: () => <div data-testid="regex-fields" />,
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

const initialEntries: WorkshopAuthoringEntryListV1['entries'] = [
  { entryId: entryA, type: 'worldbook', localId: 0, label: 'A', order: 0 },
  { entryId: entryB, type: 'character', localId: 1, label: 'B', order: 1 },
  { entryId: entryC, type: 'worldbook', localId: 2, label: 'C', order: 2 },
  { entryId: regexA, type: 'regex', localId: regexLocalA, label: 'Regex A', order: 0 },
  { entryId: regexB, type: 'regex', localId: regexLocalB, label: 'Regex B', order: 1 },
];

function entryList(
  revision = 1,
  entries: WorkshopAuthoringEntryListV1['entries'] = initialEntries,
): WorkshopAuthoringEntryListV1 {
  return { draftId, revision, entries };
}

function entryReadModel(
  entryId: string,
  label: string,
  revision: number,
): WorkshopAuthoringEntryReadModelV1 {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Entry workspace test'),
    { type: 'worldbook', label },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry) throw new TypeError('Expected an entry fixture');
  return { draftId, revision, entryId, entry };
}

function characterEntryReadModel(
  entryId: string,
  label: string,
  revision: number,
): WorkshopAuthoringEntryReadModelV1 {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Character workspace test'),
    { type: 'character', label },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry) throw new TypeError('Expected a character entry fixture');
  return { draftId, revision, entryId, entry };
}

function entryWithImages(): WorkshopAuthoringEntryReadModelV1 {
  const model = entryReadModel(entryA, 'A', 1);
  if (model.entry.type === 'regex') throw new TypeError('Expected an entity entry fixture');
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
  initialEntry?: WorkshopAuthoringEntryReadModelV1 | null;
  initialList?: WorkshopAuthoringEntryListV1;
  onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}> = {}) {
  const initialList = options.initialList ?? entryList();
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <DraftEditorProvider draftId={draftId} revision={initialList.revision}>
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
            基本信息
          </a>
        ) : null}
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

function displayedEntryLabels(): readonly string[] {
  const group = screen.getByRole('region', { name: '世界书与角色顺序' });
  return within(group).getAllByRole('button', { name: /^(世界书|角色)/u })
    .map((button) => button.textContent?.replace(/^(世界书|角色)/u, '').trim() ?? '');
}

function entrySelectionButton(label: string): HTMLButtonElement {
  return screen.getByRole('button', { name: new RegExp(`^(世界书|角色)\\s*${label}$`, 'u') });
}

beforeEach(() => {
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('EntryWorkspace bulk deletion', () => {
  it('selects only visible entries and clears selection when filters change', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    const selectAll = screen.getByRole('checkbox', { name: '全选当前结果' });
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    expect(selectAll).toBePartiallyChecked();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: '删除所选（5）' })).toBeEnabled();

    await user.selectOptions(screen.getByRole('combobox', { name: '条目类型筛选' }), 'regex');
    expect(screen.getByRole('button', { name: '删除所选（0）' })).toBeDisabled();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: '删除所选（2）' })).toBeEnabled();
    await user.type(screen.getByRole('textbox', { name: '搜索条目' }), 'Regex A');
    expect(screen.getByRole('button', { name: '删除所选（0）' })).toBeDisabled();
    await user.click(selectAll);
    expect(screen.getByRole('button', { name: '删除所选（1）' })).toBeEnabled();
    await user.clear(screen.getByRole('textbox', { name: '搜索条目' }));
    expect(selectAll).not.toBeChecked();
  });

  it('keeps selection on cancelled confirmation and restores focus on exit', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    const remove = screen.getByRole('button', { name: '删除所选（1）' });
    await user.click(remove);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(remove).toHaveFocus());
    expect(screen.getByRole('checkbox', { name: '选择 A' })).toBeChecked();
    expect(api.deleteEntries).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '退出批量选择' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '批量选择' })).toHaveFocus());
    expect(screen.getByRole('button', { name: '下移 A' })).toBeEnabled();
  });

  it('saves the current entry and ordering before deleting multiple entries once', async () => {
    const user = userEvent.setup();
    const remaining = initialEntries.filter(({ entryId }) => entryId !== entryA && entryId !== regexA);
    api.getEntryList.mockResolvedValue(entryList(4, remaining));
    api.updateEntry.mockResolvedValue({ revision: 2, changed: true });
    api.reorderEntries.mockResolvedValue({ revision: 3, changed: true });
    api.deleteEntries.mockResolvedValue({ revision: 4, changed: true });
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.change(screen.getByRole('textbox', { name: '世界书名称' }), { target: { value: 'Changed A' } });
    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    expect(screen.queryByRole('textbox', { name: '世界书名称' })).not.toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.has('entry')).toBe(false);
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 Regex A' }));
    await user.click(screen.getByRole('button', { name: '删除所选（2）' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除 2 个条目' }));

    await waitFor(() => expect(screen.getByRole('status', { name: '条目操作结果' })).toHaveTextContent('已删除 2 个条目'));
    expect(api.deleteEntries).toHaveBeenCalledExactlyOnceWith({ draftId, expectedRevision: 3, entryIds: [entryA, regexA] });
    expect(screen.queryByRole('button', { name: /^世界书A$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /世界书C/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '批量选择' })).toHaveFocus());
  });

  it('locks collection controls until the mutation and reload finish', async () => {
    const user = userEvent.setup();
    const response = deferred<{ revision: number; changed: boolean }>();
    api.deleteEntries.mockReturnValue(response.promise);
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    await user.click(screen.getByRole('button', { name: '删除所选（1）' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '删除 1 个条目' }));
    expect(within(dialog).getByRole('button', { name: '删除 1 个条目' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '搜索条目', hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: '退出批量选择', hidden: true })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => response.resolve({ revision: 2, changed: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('retains selection and displays a failed deletion before allowing retry', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValueOnce(new Error('删除服务暂时不可用'));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    await user.click(screen.getByRole('button', { name: '删除所选（1）' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除 1 个条目' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('无法删除所选条目'))).toBe(true);
    expect(screen.getByRole('checkbox', { name: '选择 A' })).toBeChecked();
    expect(screen.getByRole('button', { name: '删除所选（1）' })).toBeEnabled();
  });

  it.each(['unavailable', 'stale revision'])('reports a committed deletion with a %s reload and blocks further writes', async (failure) => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    if (failure === 'stale revision') api.getEntryList.mockResolvedValue(entryList(1));
    else api.getEntryList.mockRejectedValue(new Error('列表不可用'));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    await user.click(screen.getByRole('button', { name: '删除所选（1）' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除 1 个条目' }));
    await waitFor(() => expect(screen.getByRole('alert', { name: '条目操作结果' })).toHaveTextContent('删除已完成'));
    expect(screen.getByRole('alert', { name: '条目操作结果' })).toHaveTextContent('重新载入');
    expect(screen.getByRole('button', { name: '批量选择' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '新条目名称' })).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('does not offer deletion for read-only drafts', () => {
    renderWorkspace({ editable: false });
    expect(screen.getByRole('button', { name: '批量选择' })).toBeDisabled();
  });

  it('keeps the current editor open if its pending changes cannot be saved', async () => {
    const user = userEvent.setup();
    api.updateEntry.mockRejectedValue(new Error('Save unavailable'));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    fireEvent.change(screen.getByRole('textbox', { name: '世界书名称' }), { target: { value: '未保存内容' } });
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    expect(screen.getByRole('textbox', { name: '世界书名称' })).toHaveValue('未保存内容');
    expect(screen.queryByRole('checkbox', { name: '全选当前结果' })).not.toBeInTheDocument();
    expect(api.deleteEntries).not.toHaveBeenCalled();
  });

  it('requires a reload after a revision conflict without retrying the deletion', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockRejectedValue(new DraftRevisionConflictError());
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '选择 A' }));
    await user.click(screen.getByRole('button', { name: '删除所选（1）' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除 1 个条目' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: '选择 A' })).toBeChecked();
    expect(screen.getByRole('button', { name: '删除所选（1）' })).toBeDisabled();
    expect(api.deleteEntries).toHaveBeenCalledTimes(1);
  });

  it('returns to an accessible empty list after deleting the final entries', async () => {
    const user = userEvent.setup();
    api.deleteEntries.mockResolvedValue({ revision: 2, changed: true });
    api.getEntryList.mockResolvedValue(entryList(2, []));
    renderWorkspace();
    await user.click(screen.getByRole('button', { name: '批量选择' }));
    await user.click(screen.getByRole('checkbox', { name: '全选当前结果' }));
    await user.click(screen.getByRole('button', { name: '删除所选（5）' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除 5 个条目' }));
    await screen.findByText('没有匹配的条目。');
    expect(screen.getByRole('button', { name: '批量选择' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('complementary')).toHaveFocus());
    expect(screen.getByRole('textbox', { name: '新条目名称' })).toBeEnabled();
  });
});

describe('EntryWorkspace ordering coordination', () => {
  it('guides enabled characters only after confirming the missing dependency', async () => {
    const user = userEvent.setup();
    const response = deferred<WorkshopAuthoringEditorRelationsV1>();
    api.getRelationsSection.mockReturnValue(response.promise);
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });

    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();
    await act(async () => response.resolve({ draftId, revision: 1, dependencies: {}, conflicts: {} }));
    expect(await screen.findByRole('link', { name: '设置角色池依赖' })).toHaveAttribute(
      'href',
      `/workshop/drafts/${draftId}/relations`,
    );

    await user.click(screen.getByRole('checkbox', { name: '启用条目' }));

    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();
  });

  it('does not show a missing-dependency notice after the component was added', async () => {
    const response = deferred<WorkshopAuthoringEditorRelationsV1>();
    api.getRelationsSection.mockReturnValue(response.promise);
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });

    await act(async () => response.resolve({
      draftId,
      revision: 1,
      dependencies: { [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: '^5.3.0' },
      conflicts: {},
    }));

    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();
    expect(screen.queryByText(/启用的角色条目需要/u)).not.toBeInTheDocument();
  });

  it('does not apply editable-draft dependency advice to a read-only character', () => {
    renderWorkspace({ editable: false, initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();
  });

  it('keeps character naming guidance inside the accessible help hint', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    expect(screen.queryByText(/请直接填写角色姓名/u)).not.toBeInTheDocument();

    const help = screen.getByRole('button', { name: '查看角色名称说明' });
    await user.click(help);
    const guidance = screen.getByRole('dialog', { name: '角色名称说明' });
    expect(guidance).toHaveTextContent('英文下划线');
    expect(guidance).toHaveTextContent('扩展角色：');
    expect(guidance).toHaveTextContent('·');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '角色名称说明' })).not.toBeInTheDocument();
    await waitFor(() => expect(help).toHaveFocus());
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
    fireEvent.click(screen.getByRole('button', { name: '预览' }));
    await screen.findByLabelText('注入内容 Markdown 预览');

    fireEvent.click(screen.getByRole('button', { name: '正文资源引用无效' }));

    const source = await screen.findByLabelText('注入内容');
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByRole('button', { name: '原文' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps real keyboard input and validates the field after blur', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    const editor = screen.getByRole('article', { name: 'A' });
    const displayName = screen.getByRole('textbox', { name: '世界书名称' });
    await user.type(displayName, ' ');

    expect(displayName).toHaveValue('A ');
    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();

    await user.tab();

    expect(within(editor).getByRole('status')).toBeInTheDocument();
    expect(within(editor).getByRole('status')).toHaveTextContent('点击问题');
    expect(within(editor).getByRole('status')).toHaveTextContent('版本与提交');
  });

  it('updates the selected row issue indicator when the current entry changes', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    renderWorkspace({ initialEntry: model });

    const row = within(screen.getByRole('region', { name: '世界书与角色顺序' }))
      .getByRole('button', { name: /^世界书/u, pressed: true });
    expect(within(row).getByRole('img', { name: /待处理问题/u })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '关闭递归' }));

    expect(within(row).queryByRole('img', { name: /待处理问题/u })).not.toBeInTheDocument();
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows current entry JSON only while the read-only data view is open', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const summary = screen.getByText(/查看条目数据/u);
    expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument();

    await user.click(summary);
    expect(await screen.findByText(/"displayName": "A"/u)).toBeInTheDocument();
    await user.click(summary);
    await waitFor(() => expect(screen.queryByText(/"displayName":/u)).not.toBeInTheDocument());

    await user.type(screen.getByRole('textbox', { name: '世界书名称' }), ' edited');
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
    expect(notice).toHaveTextContent('条目提示与检查');
    expect(notice).toHaveTextContent('该条目开启了递归激活，请检查并确认。');
    expect(notice).toHaveTextContent('点击问题可跳到对应字段进行确认。');

    const issueLink = within(editor).getByRole('button', { name: '该条目开启了递归激活，请检查并确认。' });
    await user.click(issueLink);

    const preventRecursionCheckbox = screen.getByRole('checkbox', { name: '激活后停止继续扫描' });
    expect(preventRecursionCheckbox).toHaveFocus();
  });

  it('closes recursion activation for the current entry from the warning action', async () => {
    const user = userEvent.setup();
    const model = entryReadModel(entryA, 'A', 1);
    if (model.entry.type !== 'worldbook') throw new TypeError('Expected worldbook fixture');
    model.entry.content.worldbook.extensions.prevent_recursion = false;
    renderWorkspace({ initialEntry: model });

    const editor = screen.getByRole('article', { name: 'A' });
    await user.click(within(editor).getByRole('button', { name: '关闭递归' }));

    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '激活后停止继续扫描' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '不扫描本条目的内容' })).toBeChecked();

    await user.click(screen.getByRole('button', { name: '立即保存更改' }));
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
    await user.click(within(editor).getByRole('button', { name: '关闭所有条目递归' }));

    await waitFor(() => expect(api.disableEntryRecursion).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
    }));
    await waitFor(() => expect(api.getEntry).toHaveBeenCalledWith(draftId, entryA));
    await waitFor(() => expect(within(editor).queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: '激活后停止继续扫描' })).toBeChecked();
    expect(screen.getByText('已关闭所有条目的递归激活。')).toBeInTheDocument();
  });

  it.each(['扩展角色:雪', '角色详情：雪', '雪_夜'])('explains character naming and clears feedback after correcting %s', async (invalidName) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, '雪', 1) });
    const displayName = screen.getByRole('textbox', { name: '角色名称' });

    await user.clear(displayName);
    await user.type(displayName, invalidName);
    await user.tab();

    const issue = screen.getByRole('button', { name: /角色名称.*冒号/ });
    await user.click(issue);
    expect(displayName).toHaveFocus();
    expect(displayName).toHaveValue(invalidName);

    await user.clear(displayName);
    await user.type(displayName, '艾琳·夜风');
    await user.tab();

    expect(screen.queryByRole('button', { name: /角色名称.*冒号/ })).not.toBeInTheDocument();
    expect(displayName).toHaveValue('艾琳·夜风');
  });

  it('defaults only the completed current name into primary keys and saves it once', async () => {
    const model = characterEntryReadModel(entryB, '雪', 1);
    if (model.entry.type !== 'character') throw new Error('Expected character fixture');
    model.entry.content.worldbook.keys = ['雪', '艾', '别名'];
    model.entry.content.worldbook.secondary_keys = ['冬季'];
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: model });
    const name = screen.getByRole('textbox', { name: '角色名称' });

    await user.clear(name);
    await user.type(name, '艾琳');
    // The intermediate name matches an unrelated key; typing must not remove it.
    expect(screen.getByRole('button', { name: '删除关键词 艾' })).toBeInTheDocument();
    await user.tab();

    expect(screen.getByRole('button', { name: '删除关键词 雪' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '删除关键词 艾琳' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '删除关键词 艾' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '立即保存更改' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({
        content: expect.objectContaining({
          displayName: '艾琳',
          worldbook: expect.objectContaining({ keys: ['雪', '艾', '别名', '艾琳'], secondary_keys: ['冬季'] }),
        }),
      }),
    })));

    // It is a default, not a locked keyword or a new save-time invariant.
    await user.click(screen.getByRole('button', { name: '删除关键词 艾琳' }));
    expect(screen.queryByRole('button', { name: '删除关键词 艾琳' })).not.toBeInTheDocument();
  });

  it('adds a missing name after editing a legacy character without writing on open', async () => {
    const model = characterEntryReadModel(entryB, '雪', 1);
    if (model.entry.type !== 'character') throw new Error('Expected character fixture');
    model.entry.content.worldbook.keys = ['冬季'];
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: model });
    expect(screen.queryByRole('button', { name: '立即保存更改' })).not.toBeInTheDocument();
    const name = screen.getByRole('textbox', { name: '角色名称' });

    await user.click(name);
    await user.tab();

    expect(screen.getByRole('button', { name: '删除关键词 雪' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '删除关键词 冬季' })).toBeInTheDocument();
  });

  it('does not create name keys when renaming a normal worldbook', async () => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });
    const name = screen.getByRole('textbox', { name: '世界书名称' });
    await user.clear(name);
    await user.type(name, '普通世界书');
    await user.tab();
    expect(screen.queryByRole('button', { name: /删除关键词/ })).not.toBeInTheDocument();
  });

  it('converts a Character directly because both entity kinds share the complete content shape', async () => {
    api.getEntryList.mockResolvedValue(entryList(2, initialEntries.map((item) => (
      item.type === 'character' ? { ...item, type: 'worldbook' as const } : item
    ))));
    api.getEntry.mockResolvedValue(entryReadModel(entryB, 'B', 2));
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    fireEvent.click(screen.getByRole('button', { name: '转为世界书' }));

    await waitFor(() => expect(api.convertEntry).toHaveBeenCalledWith({
      draftId,
      entryId: entryB,
      expectedRevision: 1,
      targetType: 'worldbook',
    }));
  });

  it('converts a Worldbook to Character through the same discriminant-only command', async () => {
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(screen.getByRole('button', { name: '转换为角色' }));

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

    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    await waitFor(() => expect(entryButton).toHaveFocus());
    expect(entryButton).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    ['worldbook', () => entryReadModel(entryA, 'A', 1)],
    ['character', () => characterEntryReadModel(entryB, 'B', 1)],
  ] as const)('edits image theme, tags, and comment for a %s entry', async (_kind, fixture) => {
    const user = userEvent.setup();
    renderWorkspace({ initialEntry: fixture() });

    await user.click(screen.getByRole('button', { name: '添加条目图片' }));
    await user.click(await screen.findByRole('option', { name: '不使用图片' }));

    expect(screen.getByRole('button', { name: '条目图片 1' })).toBeInTheDocument();
    const theme = screen.getByRole('textbox', { name: 'Theme' });
    const tags = screen.getByRole('textbox', { name: 'Tags' });
    const comment = screen.getByRole('textbox', { name: 'Comment（可选）' });
    expect(theme).toHaveValue('default');

    await user.clear(theme);
    await user.type(theme, 'night');
    await user.type(comment, 'Night scene');
    await user.type(tags, 'snow');
    await user.keyboard('{Enter}');

    expect(theme).toHaveValue('night');
    expect(comment).toHaveValue('Night scene');
    expect(tags).toHaveValue('');

    await user.click(screen.getByRole('button', { name: '立即保存更改' }));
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

    fireEvent.click(screen.getByRole('button', { name: '添加条目图片' }));
    expect(screen.getByRole('button', { name: '选择条目图片' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上传' })).toBeDisabled();

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: '选择条目图片' }), {
      dataTransfer: { files: [file] },
    });
    expect(screen.getByText('portrait.png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '上传' }));

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith({
      file,
      draftId,
      expectedRevision: 1,
      operation: {
        kind: 'create',
        label: '条目图片',
        path: expect.stringMatching(/^assets\/image-[0-9a-f-]+\.webp$/u),
      },
      onProgress: expect.any(Function),
    }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '选择条目图片' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '条目图片 1' })).toBeInTheDocument();
  });

  it('immediately saves the first image dropped on an empty entry', async () => {
    preparePortraitUpload();
    renderWorkspace({ initialEntry: characterEntryReadModel(entryB, 'B', 1) });

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: '添加条目图片' }), {
      dataTransfer: { files: [file] },
    });

    expect(await screen.findByRole('button', { name: '条目图片 1' })).toBeInTheDocument();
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
    fireEvent.drop(screen.getByRole('button', { name: '添加条目图片' }), {
      dataTransfer: { files: [file] },
    });

    expect(await screen.findByRole('button', { name: '条目图片 1' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '保存失败，点击重试' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: '保存失败，点击重试' })).not.toBeInTheDocument();
  });

  it('persists image order and deletion through the shared entry controller', async () => {
    renderWorkspace({ initialEntry: entryWithImages() });

    fireEvent.click(screen.getByRole('button', { name: '下移图片 1' }));

    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));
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
    // 下移后视图跟随被移动的图片,先切回第 1 页再删除。
    fireEvent.click(screen.getByRole('button', { name: '第 1 张图片' }));
    fireEvent.click(screen.getByRole('button', { name: '删除图片 1' }));

    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));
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

    // 一次只渲染当前页的一张卡片。
    expect(screen.getByRole('textbox', { name: 'Theme' })).toHaveValue('day');
    expect(screen.getByRole('button', { name: '第 1 张图片' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: '上一张图片' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '第 2 张图片' }));
    expect(screen.getByRole('textbox', { name: 'Theme' })).toHaveValue('night');
    expect(screen.getByRole('button', { name: '下一张图片' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '上一张图片' }));
    expect(screen.getByRole('textbox', { name: 'Theme' })).toHaveValue('day');
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByRole('textbox', { name: 'Theme' })).toHaveValue('night');
  });

  it('flushes a newly reordered list before replaying an immediate section navigation', async () => {
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });
    renderWorkspace({ onNavigate });

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);

    fireEvent.click(screen.getByRole('link', { name: '基本信息' }));

    await waitFor(() => expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
    }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-state', 'clean');
  });

  it('coalesces consecutive worldbook and Regex moves into one latest-value save', async () => {
    vi.useFakeTimers();
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.click(screen.getByRole('button', { name: '下移 Regex A' }));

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
    });
  });

  it('retains the local order and globally blocks later autosaves after a 409', async () => {
    api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError('草稿版本冲突'));
    const onNavigate = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });
    renderWorkspace({ onNavigate });

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.click(screen.getByRole('link', { name: '基本信息' }));

    await waitFor(() => expect(screen.getByTestId('coordinator')).toHaveAttribute(
      'data-blocked',
      'true',
    ));
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-state', 'conflict');
    expect(displayedEntryLabels().slice(0, 3)).toEqual(['B', 'A', 'C']);
    expect(api.reorderEntries).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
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

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.change(screen.getByRole('textbox', { name: '新条目名称' }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));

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
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.getEntry).toHaveBeenCalledWith(draftId, newEntryId));
  });

  it('flushes ordering before a replace import and unloads the replaced selection', async () => {
    const importedRegexId = '123e4567-e89b-42d3-a456-426614174001';
    api.importEntries.mockResolvedValue({ revision: 3, changed: true });
    api.getEntryList.mockResolvedValue(entryList(3, [{
      entryId: newEntryId,
      type: 'regex',
      localId: importedRegexId,
      label: 'Imported regex',
      order: 0,
    }]));
    renderWorkspace({ initialEntry: entryReadModel(entryA, 'A', 1) });

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.click(screen.getByRole('button', { name: '导入 Tavern JSON' }));
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: {
        value: JSON.stringify({
          id: importedRegexId,
          scriptName: 'Imported regex',
          findRegex: 'snow',
          placement: [2],
        }),
      },
    });
    fireEvent.change(screen.getByRole('combobox', { name: '导入模式' }), {
      target: { value: 'replace' },
    });
    fireEvent.click(screen.getByRole('button', { name: '预览转换结果' }));
    fireEvent.click(screen.getByRole('button', { name: '继续覆盖' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '覆盖现有条目？' }))
      .getByRole('button', { name: '确认覆盖' }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 2,
      mode: 'replace',
      entries: [expect.objectContaining({
        type: 'regex',
        sourceId: importedRegexId,
      })],
    }));
    expect(api.reorderEntries).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      worldbookOrder: [entryB, entryA, entryC],
      regexOrder: [regexA, regexB],
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('article', { name: 'A' }))
      .not.toBeInTheDocument());
    expect(screen.getByRole('status', { name: '导入结果' }))
      .toHaveTextContent('已覆盖并导入 1 个条目');
  });

  it('shows a later ordering failure instead of an earlier successful import', async () => {
    const user = userEvent.setup();
    api.reorderEntries.mockRejectedValueOnce(new DraftRevisionConflictError());
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: '导入 Tavern JSON' }));
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: {
        value: JSON.stringify({
          id: '123e4567-e89b-42d3-a456-426614174001',
          scriptName: 'Imported regex',
          findRegex: 'snow',
          placement: [2],
        }),
      },
    });
    await user.click(screen.getByRole('button', { name: '预览转换结果' }));
    await user.click(screen.getByRole('button', { name: '追加 1 个条目' }));
    expect(await screen.findByRole('status', { name: '导入结果' })).toHaveTextContent('已追加导入');

    await user.click(screen.getByRole('button', { name: '下移 A' }));
    await user.click(screen.getByRole('button', { name: '立即保存更改' }));

    const workspace = screen.getByRole('region', { name: '内容条目' });
    const error = await within(workspace).findByRole('alert');
    expect(error).toHaveTextContent(/其它页面更新.*重新读取/u);
    expect(error).not.toHaveTextContent('已追加导入');
    await user.click(within(workspace).getByRole('button', { name: /查看.*错误/u }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/其它页面更新.*重新读取/u);
    await user.keyboard('{Escape}');
  });

  it('reports a committed import separately when its authoritative list refresh fails', async () => {
    api.getEntryList.mockRejectedValue(new Error('读取失败'));
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '导入 Tavern JSON' }));
    fireEvent.change(screen.getByRole('textbox', { name: '粘贴 Tavern JSON' }), {
      target: {
        value: JSON.stringify({
          id: '123e4567-e89b-42d3-a456-426614174001',
          scriptName: 'Imported regex',
          findRegex: 'snow',
          placement: [2],
        }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '预览转换结果' }));
    fireEvent.click(screen.getByRole('button', { name: '追加 1 个条目' }));

    await waitFor(() => expect(api.importEntries).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('alert', { name: '导入结果' }))
      .toHaveTextContent('导入已提交'));
    expect(screen.getByRole('alert', { name: '导入结果' }))
      .toHaveTextContent('列表刷新失败');
    expect(screen.getByTestId('coordinator')).toHaveAttribute('data-blocked', 'true');
    expect(entrySelectionButton('A')).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: '导入 Tavern JSON' })).not.toBeInTheDocument();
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

    fireEvent.change(screen.getByRole('textbox', { name: '新条目名称' }), {
      target: { value: 'New' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));
    await act(async () => {
      await Promise.resolve();
    });

    const moveButton = screen.getByRole('button', { name: '下移 A' });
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

    fireEvent.click(screen.getByRole('button', { name: '下移 A' }));
    fireEvent.click(screen.getByRole('button', { name: '删除条目' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: '删除条目',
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
    });
    await waitFor(() => expect(api.getEntryList).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('删除条目？')).not.toBeInTheDocument());
    // A was moved between B and C before deletion, so focus advances to C.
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

    fireEvent.click(screen.getByRole('button', { name: '删除条目' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {
      name: '删除条目',
    }));
    await waitForWithFakeTimers(() => expect(api.deleteEntry).toHaveBeenCalledTimes(1));

    const dragHandle = screen.getByRole('button', { name: '拖动排序 A', hidden: true });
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

    const name = screen.getByRole('textbox', { name: '角色名称' });
    await user.clear(name);
    await user.type(name, '白露');
    await user.tab();
    expect(screen.getByRole('button', { name: '删除关键词 白露' })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: '主要关键词' }), '旅人{Enter}');
    const content = screen.getByRole('textbox', { name: '注入内容' });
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
    expect(screen.getByRole('button', { name: '添加条目图片' })).toBeEnabled();
    expect(screen.queryByText(/条目 ID/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除条目' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '转为世界书' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '次要关键词' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '条目名称 / 备注' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: '始终激活' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '插入位置' })).not.toBeInTheDocument();
    expect(screen.queryByText('高级设置')).not.toBeInTheDocument();
    expect(screen.queryByText('查看条目数据（只读）')).not.toBeInTheDocument();
  });

  it('keeps character fields and image changes read-only when editing is unavailable', () => {
    renderSingleCharacter(false);
    expect(screen.getByRole('textbox', { name: '角色名称' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '主要关键词' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '注入内容' })).toHaveAttribute('aria-readonly', 'true');
    expect(screen.getByRole('button', { name: '添加条目图片' })).toBeDisabled();
  });
});
