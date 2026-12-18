import type { WorkshopDraftReplacementEntry } from '@daoyuan/domain/entry-content';
import { createDymodTestWorldbook, createTestReplacementRegex } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopReplacementOriginalV1,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { createWorkshopDraftTools, type WorkshopDraftToolApi } from './workshop-draft-tools';

const draftId = '01890f00-0000-7000-8000-000000000002';
const replacementId = 'entry_01890f00-0000-7000-8000-0000000000aa';
const { target, regexContent } = createTestReplacementRegex();
const original: WorkshopReplacementOriginalV1 = { target, ownerVersion: '5.6.0', kind: 'regex', content: regexContent };

function editor(): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: { packageRecordId: '01890f00-0000-7000-8000-000000000001', packageId: 'mod:test', packageType: 'mod', slug: 'test_mod', removedAt: null },
    stage: 'draft',
    draft: { draftId, revision: 3, displayName: '测试作品', frozen: false, updatedAt: '2026-08-29T00:00:00+08:00' },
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

function harness(dependencies: Record<string, string> = { 'daoyuan.core': '^5.6.0' }) {
  const server: { revision: number; entry: WorkshopDraftReplacementEntry } = {
    revision: 3,
    entry: { type: 'regex', operation: 'replace', target, patch: [] },
  };
  const coordinator = new DraftMutationCoordinator({ draftId, revision: 3 });
  const collection = { entries: [], worldbookOrder: [], regexOrder: [], scriptOrder: [] };
  coordinator.register('entries', { revision: 3, value: collection }, {
    load: async () => ({ revision: server.revision, value: collection }),
    save: async (_value, expectedRevision) => ({ revision: expectedRevision, changed: false }),
  });
  const bump = async ({ expectedRevision }: Readonly<{ expectedRevision: number }>) => {
    server.revision = expectedRevision + 1;
    return { draftId, revision: server.revision, changed: true, payloadBytes: 1 };
  };
  const api = {
    getAssets: vi.fn(async () => ({ draftId, revision: server.revision, assets: [] })),
    getRelationsSection: vi.fn(async () => ({ draftId, revision: server.revision, dependencies, conflicts: {} })),
    getReplacementOriginal: vi.fn(async (): Promise<WorkshopReplacementOriginalV1> => original),
    listReplacementTargets: vi.fn(async () => ({
      ownerId: 'daoyuan.core', ownerVersion: '5.6.0', entries: [{ entryId: target.entryId, kind: 'regex', label: 'Workshop slot 1' }],
    })),
    getEntry: vi.fn(async () => ({
      draftId, revision: server.revision, contentVersion: 5, entryId: replacementId,
      entry: server.entry,
    })),
    createEntry: vi.fn(async (input: Readonly<{ expectedRevision: number; entry: WorkshopDraftReplacementEntry }>) => {
      server.entry = input.entry;
      return { ...await bump(input), entryId: replacementId };
    }),
    updateEntry: vi.fn(async (input: Readonly<{ expectedRevision: number; entry: WorkshopDraftReplacementEntry }>) => {
      server.entry = input.entry;
      return bump(input);
    }),
  };
  const tools = createWorkshopDraftTools({
    coordinator,
    editor: editor(),
    currentBinding: null,
    getCurrentBinding: () => null,
    invalidateCurrentBinding: vi.fn(),
    mutationToolsEnabled: true,
    applyReleaseCommand: vi.fn(),
    getStructuralAnchor: () => 'entries',
    api: api as unknown as Partial<WorkshopDraftToolApi>,
  });
  const find = (name: string) => tools.find((candidate) => candidate.name === name)!;
  return {
    api,
    manage: find('daoyuan.workshop.manage_entries'),
    inspect: find('daoyuan.workshop.inspect_draft'),
    dependencies: find('daoyuan.workshop.manage_dependencies'),
  };
}

describe('replacement WebMCP tools', () => {
  it('lists the entries an owner version offers', async () => {
    const h = harness();
    await expect(h.inspect.execute({ view: 'replacement_targets', ownerId: 'daoyuan.core', ownerVersion: '5.6.0' }))
      .resolves.toMatchObject({ ok: true, data: { entries: [{ entryId: target.entryId, kind: 'regex' }] } });
  });

  it('creates a replacement from the edited form, keeping identity, and reports a missing owner dependency', async () => {
    const h = harness({});
    const result = await h.manage.execute({
      action: 'create_replacement', expectedRevision: 3, target, ownerVersion: '5.6.0',
      edited: { ...regexContent, disabled: false },
    });
    expect(result).toMatchObject({
      ok: true,
      data: { entryId: replacementId, operation: 'replace', target, patchOperations: 1, ownerDependencyMissing: true },
    });
    expect(h.api.createEntry).toHaveBeenCalledWith(expect.objectContaining({
      ownerVersion: '5.6.0', entry: { operation: 'replace', type: 'regex', target, patch: [{ op: 'replace', path: '/disabled', value: false }] },
    }));
  });

  it('edits a body when the asset list is unavailable', async () => {
    const h = harness();
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
    const content = {
      displayName: 'Snow', images: [],
      worldbook: { ...createDymodTestWorldbook(), content: 'Ascension\nSurvive three trials.\nGain five years of life.\n' },
    };
    const textPatch = {
      baseVersion: '5.6.0', baseHash: 'sha256:de63cb9b8e08f9808610b39b8d5632737d816110532b75aafeeafc1e900d7834',
      diff: '@@ -1 +1 @@\n-Ascension\n+Awakening\n',
    };
    h.api.getReplacementOriginal.mockResolvedValue({ target, ownerVersion: '5.6.0', kind: 'worldbook', content });
    h.api.getAssets.mockRejectedValue(new Error('Unavailable'));
    await expect(h.manage.execute({
      action: 'create_replacement', expectedRevision: 3, target, ownerVersion: '5.6.0',
      patch: [], textPatch,
    })).resolves.toMatchObject({ ok: true, data: { hasTextPatch: true, patchOperations: 0 } });
    expect(h.api.createEntry.mock.calls[0]![0].entry).toStrictEqual({ type: 'worldbook', operation: 'replace', target, textPatch });
    await expect(h.inspect.execute({ view: 'replacement', entryId: replacementId, ownerVersion: '5.6.0' }))
      .resolves.toMatchObject({ ok: true, data: { edited: { worldbook: { content: 'Awakening\nSurvive three trials.\nGain five years of life.\n' } } } });
  });

  it('updates a replacement with an explicit patch and inspects its original and edited result', async () => {
    const h = harness();
    await expect(h.manage.execute({
      action: 'update_replacement', expectedRevision: 3, entryId: replacementId, ownerVersion: '5.6.0',
      patch: [{ op: 'replace', path: '/replaceString', value: 'c' }],
    })).resolves.toMatchObject({ ok: true, data: { operation: 'replace', target, revision: 4 } });
    await expect(h.inspect.execute({ view: 'replacement', entryId: replacementId, ownerVersion: '5.6.0' }))
      .resolves.toMatchObject({
        ok: true,
        data: {
          operation: 'replace', target, ownerVersion: '5.6.0',
          original: { replaceString: 'b' }, edited: { replaceString: 'c' },
          patch: [{ op: 'replace', path: '/replaceString', value: 'c' }],
        },
      });
  });

  it.each([
    { edited: { ...regexContent, scriptName: 'Renamed' } },
    { patch: [{ op: 'replace', path: '/scriptName', value: 'Renamed' }] },
  ])('rejects an identity change before writing %j', async change => {
    const h = harness();
    await expect(h.manage.execute({
      action: 'create_replacement', expectedRevision: 3, target, ownerVersion: '5.6.0',
      ...change,
    })).resolves.toMatchObject({ ok: false, error: { code: 'REPLACEMENT_PATCH_INVALID' } });
    expect(h.api.createEntry).not.toHaveBeenCalled();
  });
});

describe('dependency WebMCP targets', () => {
  it('sets only core and package dependencies', async () => {
    const h = harness();
    const componentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    await expect(h.dependencies.execute({ action: 'set', expectedRevision: 3, targetId: componentId, range: '^5.6.0' }))
      .rejects.toThrow();
    expect(JSON.stringify(h.dependencies.inputSchema)).toContain('ID of daoyuan.core or a published MOD/DLC to depend on');
  });
});
