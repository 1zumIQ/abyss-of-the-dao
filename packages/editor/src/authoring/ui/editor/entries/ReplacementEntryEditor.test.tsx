/** @vitest-environment jsdom */

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { createTestReplacementRegex } from '@daoyuan/domain/mod-content/testing/fixtures';
import { uiMessages } from '@daoyuan/ui/messages';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEntryReadModel,
  WorkshopReplacementOriginalV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';
import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { DraftEditorProvider, DraftMutationRequestError, useDraftCoordinator, useDraftSection } from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { EntryEditor } from './EntryEditor';
import { messages } from './messages';

// Tooltips measure their trigger; jsdom has no ResizeObserver.
vi.stubGlobal('ResizeObserver', class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
});

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const api = vi.hoisted(() => ({
  getEntry: vi.fn(),
  deleteEntry: vi.fn(),
  getReplacementOriginal: vi.fn(),
  updateEntry: vi.fn(),
  getRelationsSection: vi.fn(),
  saveRelationsSection: vi.fn(),
  searchRegistryTargets: vi.fn(),
}));
vi.mock('../../api/entries', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/entries')>(),
  getEntry: api.getEntry,
  updateEntry: api.updateEntry,
  deleteEntry: api.deleteEntry,
}));
vi.mock('../../api/replacements', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/replacements')>(),
  getReplacementOriginal: api.getReplacementOriginal,
}));
vi.mock('../../api/relations', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/relations')>(),
  getRelationsSection: api.getRelationsSection,
  saveRelationsSection: api.saveRelationsSection,
  searchRegistryTargets: api.searchRegistryTargets,
}));

const draftId = '019f7920-0000-7000-8000-000000000001';
const entryId = 'entry_019f7920-0000-7000-8000-0000000000aa';
const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.character.baixue' } as const;
const publishedImage = { url: 'https://content.example/baixue.webp', theme: 'Default', tags: [] };
const clock = installEffectTestClock();

function coreTarget(): RegistryTarget {
  return {
    kind: 'core', targetId: 'daoyuan.core', availableVersions: ['5.7.0', '5.6.0'],
    availableVersionsTruncated: false, knownCoreDependencyPath: [],
  };
}

/** A published core Character that does not take part in the character pool. */
function original(ownerVersion = '5.6.0'): WorkshopReplacementOriginalV1 {
  const { draft, entryId: createdId } = createDraftEntry(createBlankAuthoringDraft('Fixture'), { type: 'character', label: '白雪' }, {
    entryId: () => 'entry_019f7920-0000-7000-8000-000000000002',
    regexId: () => '550e8400-e29b-41d4-a716-446655440000',
  });
  const entry = draft.entries[createdId]! as unknown as { content: { worldbook: Record<string, unknown> } & Record<string, unknown> };
  return {
    target,
    ownerVersion,
    kind: 'character',
    content: {
      ...entry.content,
      worldbook: { ...entry.content.worldbook, content: '原文' },
      injection: { beautyRankings: false, automaticEncounters: false },
      images: [publishedImage],
    },
  } as WorkshopReplacementOriginalV1;
}

function readModel(patch: WorkshopEntryPatchOperation[] = []): WorkshopAuthoringEntryReadModel {
  return {
    draftId, revision: 1, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entryId,
    entry: { type: 'character', operation: 'replace', target, patch },
  } as WorkshopAuthoringEntryReadModel;
}

function editorReadModel(): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: { packageRecordId: draftId, packageId: 'mod:test', packageType: 'mod', slug: 'test', removedAt: null },
    stage: 'draft',
    draft: { draftId, revision: 1, displayName: 'Replacement test', frozen: false, updatedAt: '2026-10-25T00:00:00Z' },
    contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: 1, assetCount: 0, styleCount: 0, hasReadme: false },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true, canValidate: true, canSubmit: false, canDeletePackage: true,
      canCreateRejectedRevision: false, canCreateNextVersion: false, canViewPrivateAssets: true,
    },
  };
}

function SaveButton() {
  const coordinator = useDraftCoordinator();
  // EntryWorkspace normally owns the list flushed before a deletion.
  useDraftSection('entries', { revision: 1, value: [] }, {
    load: async () => ({ revision: 2, value: [] }),
    save: async () => ({ revision: 2, changed: false }),
  });
  return <button type="button" onClick={() => void coordinator.flush(`entry:${entryId}`)}>Save replacement</button>;
}

function renderReplacement(initial = readModel(), onDeleted?: () => void) {
  return render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0, focusThrottleInterval: 0 }}>
        <DraftEditorProvider draftId={draftId} revision={initial.revision}>
          <AuthoringIssuesProvider editor={editorReadModel()}>
            <EntryEditor
              assets={[]}
              editable
              focusPointer={null}
              initial={initial}
              onDeleted={onDeleted}
              onUploadImage={async () => 'asset_019f7920-0000-7000-8000-0000000000bb'}
              textPosition={null}
            />
            <SaveButton />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </SWRConfig>
    </clock.Provider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.searchRegistryTargets.mockResolvedValue([coreTarget()]);
  api.getRelationsSection.mockResolvedValue({ draftId, revision: 1, dependencies: { 'daoyuan.core': '~5.6.0' }, conflicts: {} });
  api.getReplacementOriginal.mockImplementation(async (_target: unknown, ownerVersion: string) => original(ownerVersion));
  api.updateEntry.mockImplementation(async ({ expectedRevision }: { expectedRevision: number }) => ({
    draftId, revision: expectedRevision + 1, changed: true, payloadBytes: 1,
  }));
});

async function settled() {
  await clock.advance(1_000);
  await waitFor(() => expect(screen.getByRole('textbox', { name: t('fields.name') })).toBeInTheDocument());
}

describe('a replacement in the entry editor', () => {
  it('opens the original of the version the Draft dependency admits, with its identifying fields locked', async () => {
    renderReplacement();
    await settled();

    expect(api.getReplacementOriginal).toHaveBeenCalledWith(target, '5.6.0');
    expect(screen.getByRole('textbox', { name: t('fields.name') })).toHaveValue('白雪');
    expect(screen.getByRole('textbox', { name: t('fields.name') })).toBeDisabled();
    expect(screen.getByText(t('fields.fromTheOriginal'))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: t('fields.nameNote') })).toBeDisabled();
    expect(screen.queryByRole('group', { name: t('fields.mvuScope') })).not.toBeInTheDocument();
    expect(screen.getByText(t('replacemententry.retainedImagesOne'))).toBeVisible();
    const changes = screen.getByRole('region', { name: t('diff.title') });
    expect(within(changes).getByText(t('diff.noChanges'))).toBeInTheDocument();
    expect(within(changes).getByText(t('diff.empty'))).toBeInTheDocument();
  });

  it('waits for the declared dependency before it opens an original', async () => {
    let declare!: (relations: unknown) => void;
    api.getRelationsSection.mockReturnValue(new Promise((resolve) => { declare = resolve; }));
    renderReplacement();
    await clock.advance(1_000);
    expect(api.getReplacementOriginal).not.toHaveBeenCalled();

    declare({ draftId, revision: 1, dependencies: { 'daoyuan.core': '~5.6.0' }, conflicts: {} });
    await settled();
    expect(api.getReplacementOriginal.mock.calls).toEqual([[target, '5.6.0']]);
  });

  it('keeps the pinned original open while the window regains focus and the declarations are read again', async () => {
    renderReplacement(readModel([{ op: 'replace', path: '/worldbook/insertion_order', value: 39 }]));
    await settled();
    const order = screen.getByRole('textbox', { name: t('fields.order') });
    api.getRelationsSection.mockClear().mockReturnValue(new Promise(() => {}));
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(api.getRelationsSection).toHaveBeenCalled());
    await clock.advance(1_000);

    expect(order).toBeInTheDocument();
    expect(api.getReplacementOriginal.mock.calls).toEqual([[target, '5.6.0']]);
  });

  it('keeps the pinned original open, and what is typed next pinned to it, after a save', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();
    api.getRelationsSection.mockClear().mockReturnValue(new Promise(() => {}));
    const order = screen.getByRole('textbox', { name: t('fields.order') });
    await user.clear(order);
    await user.type(order, '42');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await waitFor(() => expect(api.getRelationsSection).toHaveBeenCalled());
    await clock.advance(1_000);

    expect(order).toBeInTheDocument();
    await user.type(order, '0');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledTimes(2));
    expect(api.updateEntry.mock.lastCall![0]).toMatchObject({
      ownerVersion: '5.6.0', entry: { patch: [{ op: 'replace', path: '/worldbook/insertion_order', value: 420 }] },
    });
    expect(api.getReplacementOriginal.mock.calls).toEqual([[target, '5.6.0']]);
  });

  it('opens the latest original when the declarations cannot be read', async () => {
    api.getRelationsSection.mockRejectedValue(new Error('offline'));
    renderReplacement();
    await settled();

    expect(api.getReplacementOriginal.mock.calls).toEqual([[target, '5.7.0']]);
    expect(screen.getByRole('alert')).toHaveTextContent(t('replacemententry.dependenciesUnavailable'));
  });

  it('keeps the latest original open after a save while the declarations still cannot be read', async () => {
    const user = userEvent.setup();
    api.getRelationsSection.mockRejectedValueOnce(new Error('offline')).mockReturnValue(new Promise(() => {}));
    renderReplacement();
    await settled();
    const order = screen.getByRole('textbox', { name: t('fields.order') });
    await user.clear(order);
    await user.type(order, '42');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await waitFor(() => expect(api.getRelationsSection).toHaveBeenCalledTimes(2));
    await clock.advance(1_000);

    expect(order).toBeInTheDocument();
    expect(api.getReplacementOriginal.mock.calls).toEqual([[target, '5.7.0']]);
  });

  it('keeps the form closed and offers a retry when the same version returned a different target', async () => {
    api.getReplacementOriginal.mockImplementation(async (_target: unknown, ownerVersion: string) => ({
      ...original(ownerVersion),
      target: { ...target, entryId: 'daoyuan.character.another' },
    }));
    renderReplacement();
    await clock.advance(1_000);
    const retry = await screen.findByRole('button', { name: t('replacemententry.retry') });
    expect(screen.queryByRole('textbox', { name: t('fields.name') })).toBeNull();
    api.getReplacementOriginal.mockImplementation(async (_target: unknown, ownerVersion: string) => original(ownerVersion));
    await userEvent.setup().click(retry);
    await settled();
    expect(screen.getByRole('textbox', { name: t('fields.name') })).toHaveValue('白雪');
  });

  it('keeps the form mounted while clearing an order and saves the completed number', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();
    const order = screen.getByRole('textbox', { name: t('fields.order') });
    await user.clear(order);
    expect(order).toHaveFocus();
    await user.type(order, '42');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    expect(api.updateEntry.mock.calls.at(-1)?.[0].entry.patch).toContainEqual({
      op: 'replace', path: '/worldbook/insertion_order', value: 42,
    });
  });

  it('saves a recursion level of 10 without passing through any level or no delay', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();
    await user.click(screen.getByText(t('fields.advanced')));
    await user.click(screen.getByRole('checkbox', { name: t('fields.delayRecursion') }));
    await user.type(screen.getByRole('textbox', { name: t('fields.recursionLevel') }), '10');
    expect(screen.getByRole('textbox', { name: t('fields.recursionLevel') })).toHaveValue('10');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    expect(api.updateEntry.mock.calls.at(-1)?.[0].entry.patch).toContainEqual({
      op: 'replace', path: '/worldbook/extensions/delay_until_recursion', value: 10,
    });
  });

  it('says why a Regex file cannot replace the content, and takes a one-item export', async () => {
    const user = userEvent.setup();
    const regex = createTestReplacementRegex();
    api.getReplacementOriginal.mockImplementation(async (_target: unknown, ownerVersion: string) => ({
      target: regex.target, ownerVersion, kind: 'regex', content: regex.regexContent,
    }));
    renderReplacement({
      ...readModel(), entry: { type: 'regex', operation: 'replace', target: regex.target, patch: [] },
    } as WorkshopAuthoringEntryReadModel);
    await clock.advance(1_000);
    const input = await screen.findByLabelText(t('resourceentry.replaceResource'), { selector: 'input' });
    const file = (bytes: Uint8Array<ArrayBuffer>) => {
      const chosen = new File([bytes], 'export.json', { type: 'application/json' });
      Object.defineProperty(chosen, 'arrayBuffer', { value: async () => bytes.buffer });
      return chosen;
    };

    await user.upload(input, file(new Uint8Array([0xff])));
    await user.click(await screen.findByRole('button', {
      name: translate(uiMessages, 'en', 'viewFeedback', { label: t('resourceentry.replaceResource'), tone: translate(uiMessages, 'en', 'error') }),
    }));
    expect(screen.getByRole('dialog')).toHaveTextContent(t('resourceentry.replaceFileUnreadable'));
    await user.keyboard('{Escape}');

    await user.upload(input, file(new TextEncoder().encode(JSON.stringify([
      { scriptName: 'Exported', findRegex: '/rain/g', placement: [2] },
    ]))));
    expect(await screen.findByText(t('replacemententry.contentChanged'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    const { patch } = api.updateEntry.mock.calls.at(-1)![0].entry;
    expect(patch).toContainEqual({ op: 'replace', path: '/findRegex', value: '/rain/g' });
    // The original keeps its name and ID.
    expect(patch.map(({ path }: { path: string }) => path)).not.toEqual(expect.arrayContaining(['/scriptName']));
  });

  it('saves the patch generated from the author’s edits against the exact original', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();

    await user.type(screen.getByRole('textbox', { name: t('fields.addPrimaryKeyword') }), '雪{Enter}');
    const version = screen.getByRole('combobox', { name: t('head.originalVersion') });
    expect(version).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalled());
    const saved = api.updateEntry.mock.calls.at(-1)![0];
    expect(saved).toMatchObject({ draftId, entryId, entry: { target }, ownerVersion: '5.6.0' });
    await waitFor(() => expect(version).toBeEnabled());
    // An appended keyword stays an append, so it merges with other providers' keywords.
    expect(saved.entry.patch).toEqual([{ op: 'add', path: '/worldbook/keys/-', value: '雪' }]);
  });

  it('converts a whole-body replacement to a signed line edit while preserving independent JSON edits', async () => {
    const user = userEvent.setup();
    const order = { op: 'replace', path: '/worldbook/insertion_order', value: 39 } as const;
    renderReplacement(readModel([order, { op: 'replace', path: '/worldbook/content', value: '原文\n追加' }]));
    await settled();

    await user.click(screen.getByRole('switch', { name: t('replacemententry.byLine') }));
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalled());
    const saved = api.updateEntry.mock.calls.at(-1)![0].entry;
    expect(saved.patch).toEqual([order]);
    expect(saved.textPatch).toMatchObject({ baseVersion: '5.6.0', diff: expect.stringContaining('+追加') });
  });

  it('shows a changed body as its line diff and reverts one block of it', async () => {
    const user = userEvent.setup();
    renderReplacement(readModel([{ op: 'replace', path: '/worldbook/content', value: '甲\n原文\n乙' }]));
    await settled();

    const changes = screen.getByRole('region', { name: t('diff.title') });
    const row = within(changes).getByRole('row', { name: /worldbook\.content/u });
    const lines = within(row).getByRole('group', { name: 'Line changes' });
    expect(lines).toHaveTextContent('甲');
    expect(lines).toHaveTextContent('乙');
    const reverts = within(lines).getAllByRole('button', { name: t('diff.revert') });
    expect(reverts).toHaveLength(2);
    await user.click(reverts[1]!);

    expect(within(row).getByRole('group', { name: 'Line changes' })).not.toHaveTextContent('乙');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    await waitFor(() => expect(api.updateEntry.mock.calls.at(-1)?.[0].entry.patch).toContainEqual({
      op: 'replace', path: '/worldbook/content', value: '甲\n原文',
    }));
  });

  it('switches a changed body between source, full diff and preview, and leaves Full diff once it matches the original', async () => {
    const user = userEvent.setup();
    renderReplacement(readModel([{ op: 'replace', path: '/worldbook/content', value: '甲\n原文\n乙' }]));
    await settled();

    const views = screen.getByRole('group', { name: t('fields.contentView') });
    const option = (name: string) => within(views).getByRole('button', { name });
    expect(within(views).getAllByRole('button').map((button) => button.textContent)).toEqual([
      t('fields.contentViewSource'), t('fields.contentViewDiff'), t('fields.contentViewPreview'),
    ]);
    await waitFor(() => expect(document.querySelectorAll('.c-code .cm-diff-line')).toHaveLength(2));
    const editor = screen.getByRole('textbox', { name: t('fields.content') });
    // The content's label carries the Changed mark and its footer says it was edited.
    expect(editor.closest('.c-field')?.querySelector('.c-mark')).toHaveTextContent(t('fields.changed'));
    expect(editor.closest('.c-code')).toHaveTextContent(t('fields.contentEdited'));

    await user.click(option(t('fields.contentViewDiff')));
    expect(option(t('fields.contentViewDiff'))).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('textbox', { name: t('fields.content') })).toBeNull();
    const fullDiff = () => document.querySelector<HTMLElement>('.c-code__diff')!;
    // Every line, the unchanged one too, without collapsed runs.
    expect(fullDiff().querySelectorAll('.c-line-diff__row')).toHaveLength(3);
    await user.click(within(fullDiff()).getAllByRole('button', { name: t('diff.revert') })[0]!);
    expect(fullDiff()).not.toHaveTextContent('甲');

    await user.click(option(t('fields.contentViewPreview')));
    expect(document.querySelector('.c-code__diff')).toBeNull();
    expect(option(t('fields.contentViewPreview'))).toHaveAttribute('aria-pressed', 'true');

    await user.click(option(t('fields.contentViewDiff')));
    await user.click(within(fullDiff()).getByRole('button', { name: t('diff.revert') }));
    // The body matches the original again: back to its source, offered as Source and Preview only.
    expect(await screen.findByRole('textbox', { name: t('fields.content') })).toHaveTextContent('原文');
    expect(within(screen.getByRole('group', { name: t('fields.contentView') })).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText(t('fields.contentSame'))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: t('fields.content') }).closest('.c-field')?.querySelector('.c-mark')).toBeNull();
  });

  it('lists a changed field next to the original and reverts it', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();

    expect(screen.queryByText(t('fields.changed'))).toBeNull();
    await user.type(screen.getByRole('textbox', { name: t('fields.addPrimaryKeyword') }), '雪{Enter}');
    // The keywords' label carries the Changed mark, naming the original keywords.
    expect(screen.getByText(t('fields.changed'))).toHaveClass('c-mark');
    const changes = screen.getByRole('region', { name: t('diff.title') });
    expect(within(changes).getByText(t('diff.fieldsOne'))).toBeInTheDocument();
    const row = within(changes).getByRole('row', { name: new RegExp(t('fields.primaryKeywords'), 'u') });
    expect(within(row).getAllByText('雪').at(-1)).toHaveClass('c-tag--added');
    await user.click(within(row).getByRole('button', { name: t('diff.revert') }));

    expect(within(changes).getByText(t('diff.noChanges'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: new RegExp(`^${t('fields.removeKeyword', { value1: '雪' })}$`, 'u') })).toBeNull();
  });

  it('confirms a lost save response from the stored patch without local version metadata', async () => {
    const user = userEvent.setup();
    api.updateEntry.mockRejectedValueOnce(new DraftMutationRequestError('Offline', true));
    api.getEntry.mockResolvedValueOnce({ ...readModel([{ op: 'add', path: '/worldbook/keys/-', value: '雪' }]), revision: 2 });
    renderReplacement();
    await settled();
    await user.type(screen.getByRole('textbox', { name: t('fields.addPrimaryKeyword') }), '雪{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    await waitFor(() => expect(screen.getByRole('combobox', { name: t('head.originalVersion') })).toBeEnabled());
  });

  it('notifies the workspace once after a confirmed deletion', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    api.deleteEntry.mockResolvedValue({ draftId, revision: 2, changed: true, payloadBytes: 1 });
    renderReplacement(readModel(), onDeleted);
    await settled();
    const confirm = { name: t('entryeditor.deleteEntry') };
    await user.click(screen.getByRole('button', { name: t('head.moreActions', { value1: '白雪' }) }));
    await user.click(await screen.findByRole('menuitem', { name: t('head.delete') }));
    await user.click(within(await screen.findByRole('dialog', { name: t('deleteEntry2') })).getByRole('button', confirm));
    await clock.advance(1_000);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
  });

  it('reopens a stored patch on the original and reports one that no longer applies, starting again as the same replacement', async () => {
    const user = userEvent.setup();
    renderReplacement(readModel([{ op: 'test', path: '/worldbook/content', value: '旧原文' }]));
    await clock.advance(1_000);

    expect(await screen.findByText(t('replacemententry.patchFailedTitle'))).toBeVisible();
    expect(screen.queryByRole('textbox', { name: t('fields.name') })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t('replacemententry.recreate') }));
    expect(await screen.findByRole('textbox', { name: t('fields.name') })).toHaveValue('白雪');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith(expect.objectContaining({ entry: expect.objectContaining({ target, patch: [] }) })));
  });

  it('offers the missing direct dependency on the target owner and adds it once', async () => {
    const user = userEvent.setup();
    api.getRelationsSection.mockResolvedValue({ draftId, revision: 1, dependencies: {}, conflicts: { 'dlc:daoyuan.snow': '*' } });
    api.saveRelationsSection.mockResolvedValue({ draftId, revision: 2, changed: true, payloadBytes: 1 });
    renderReplacement();
    await settled();

    const notice = await screen.findByText(t('replacemententry.dependencyMissing', { value1: 'daoyuan.core' }));
    await user.click(within(notice.closest('[role="status"]') as HTMLElement).getByRole('button', { name: t('replacemententry.addDependency') }));
    await clock.advance(1_000);

    await waitFor(() => expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '5.7.0' }, conflicts: { 'dlc:daoyuan.snow': '*' },
    }));
  });


});
