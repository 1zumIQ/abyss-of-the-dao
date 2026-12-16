/** @vitest-environment jsdom */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEntryReadModel,
  WorkshopReplacementOriginalV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';
import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { DraftEditorProvider, useDraftCoordinator } from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { EntryEditor } from './EntryEditor';
import { messages } from './messages';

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
    draftId, revision: 1, contentVersion: 4, entryId,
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
  return <button type="button" onClick={() => void coordinator.flush(`entry:${entryId}`)}>Save replacement</button>;
}

function renderReplacement(initial = readModel()) {
  return render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
        <DraftEditorProvider draftId={draftId} revision={initial.revision}>
          <AuthoringIssuesProvider editor={editorReadModel()}>
            <EntryEditor
              assets={[]}
              editable
              focusPointer={null}
              initial={initial}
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
  await waitFor(() => expect(screen.getByRole('textbox', { name: t('entryeditor.characterName') })).toBeInTheDocument());
}

describe('a replacement in the entry editor', () => {
  it('opens the original of the version the Draft dependency admits, with its identifying fields locked', async () => {
    renderReplacement();
    await settled();

    expect(api.getReplacementOriginal).toHaveBeenCalledWith(target, '5.6.0');
    expect(screen.getByRole('textbox', { name: t('entryeditor.characterName') })).toHaveValue('白雪');
    expect(screen.getByRole('textbox', { name: t('entryeditor.characterName') })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: t('worldbookfields.entryNameNote') })).toBeDisabled();
    expect(screen.getByText(t('replacemententry.identityLocked'))).toBeVisible();
    expect(screen.getByText(t('replacemententry.retainedImages', { value1: 1 }))).toBeVisible();
    expect(screen.getByText(t('replacemententry.changes', { value1: 0 }))).toBeInTheDocument();
  });

  it('keeps the form mounted while clearing an order and saves the completed number', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();
    const order = screen.getByRole('textbox', { name: t('worldbookfields.insertionOrder') });
    await user.clear(order);
    expect(order).toHaveFocus();
    await user.type(order, '42');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);
    expect(api.updateEntry.mock.calls.at(-1)?.[0].entry.patch).toContainEqual({
      op: 'replace', path: '/worldbook/insertion_order', value: 42,
    });
  });

  it('saves the patch generated from the author’s edits against the exact original', async () => {
    const user = userEvent.setup();
    renderReplacement();
    await settled();

    await user.type(screen.getByRole('textbox', { name: t('worldbookfields.primaryKeywords') }), '雪{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save replacement' }));
    await clock.advance(1_000);

    await waitFor(() => expect(api.updateEntry).toHaveBeenCalled());
    const saved = api.updateEntry.mock.calls.at(-1)![0];
    expect(saved).toMatchObject({ draftId, entryId, entry: { target }, ownerVersion: '5.6.0' });
    // An appended keyword stays an append, so it merges with other providers' keywords.
    expect(saved.entry.patch).toEqual([{ op: 'add', path: '/worldbook/keys/-', value: '雪' }]);
  });

  it('reopens a stored patch on the original and reports one that no longer applies, starting again as the same replacement', async () => {
    const user = userEvent.setup();
    renderReplacement(readModel([{ op: 'test', path: '/worldbook/content', value: '旧原文' }]));
    await clock.advance(1_000);

    expect(await screen.findByText(t('replacemententry.patchFailedTitle'))).toBeVisible();
    expect(screen.queryByRole('textbox', { name: t('entryeditor.characterName') })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t('replacemententry.recreate') }));
    expect(await screen.findByRole('textbox', { name: t('entryeditor.characterName') })).toHaveValue('白雪');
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

  it('shows the character-pool notice once the change turns participation on for its target', async () => {
    renderReplacement(readModel([{ op: 'remove', path: '/injection' }]));
    await settled();

    expect(await screen.findByText(t('characterdependencynotice.characterPoolDlcRequired'))).toBeVisible();
  });

  it('shows no character-pool notice while the target keeps its own participation', async () => {
    api.getRelationsSection.mockResolvedValue({
      draftId, revision: 1, conflicts: {},
      dependencies: { 'daoyuan.core': '~5.6.0', [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId]: '^5.6.0' },
    });
    renderReplacement(readModel([{ op: 'replace', path: '/worldbook/content', value: '新原文' }]));
    await settled();

    expect(screen.queryByText(t('characterdependencynotice.characterPoolDlcRequired'))).not.toBeInTheDocument();
  });
});
