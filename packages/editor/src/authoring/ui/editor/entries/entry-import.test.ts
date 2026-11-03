import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TavernJsonImportEntryCandidateV2 } from '@daoyuan/editor/domain/tavern-json-import';

import { importTavernEntries } from './entry-import';

const api = vi.hoisted(() => ({
  attachCreatedEntryContent: vi.fn(),
  cancelEntryContentUpload: vi.fn(async () => undefined),
  deleteEntries: vi.fn(),
  importEntries: vi.fn(),
  prepareEntryContent: vi.fn(),
}));
vi.mock('../../api/entries', () => ({ deleteEntries: api.deleteEntries, importEntries: api.importEntries }));
vi.mock('../../api/entry-content-upload', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/entry-content-upload')>(),
  attachCreatedEntryContent: api.attachCreatedEntryContent,
  cancelEntryContentUpload: api.cancelEntryContentUpload,
  prepareEntryContent: api.prepareEntryContent,
}));

const draftId = '019f7920-0000-7000-8000-000000000001';

function regex(name: string): TavernJsonImportEntryCandidateV2 {
  return {
    type: 'regex',
    sourceId: null,
    content: {
      scriptName: name, disabled: false, runOnEdit: false, findRegex: name, trimStrings: [], replaceString: '',
      placement: [2], substituteRegex: 0, minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
    },
  };
}

const worldbook = {
  type: 'worldbook',
  sourceId: 7,
  content: { worldbook: { comment: 'North', content: 'Snow lore' } },
} as unknown as TavernJsonImportEntryCandidateV2;

/** A structural mutation applied in order against an advancing revision, as the coordinator does. */
function structuralLog() {
  const operations: string[] = [];
  let revision = 1;
  const structural = vi.fn(async (operation: string, mutate: (expectedRevision: number) => Promise<{ revision: number }>) => {
    operations.push(operation);
    revision = (await mutate(revision)).revision;
  });
  return { operations, structural };
}

function prepared(name: string) {
  return { uploadIntentId: `intent-${name}`, resourceKind: 'regex', uploaded: { seed: { name, enabled: true, localId: null } } };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.importEntries.mockImplementation(async ({ expectedRevision }) => ({ revision: expectedRevision + 1, changed: true }));
  api.deleteEntries.mockImplementation(async ({ expectedRevision }) => ({ revision: expectedRevision + 1, changed: true }));
  api.attachCreatedEntryContent.mockImplementation(async ({ expectedRevision }) => ({
    draftId, entryId: 'entry', revision: expectedRevision + 1, status: 'attached',
  }));
  api.prepareEntryContent.mockImplementation(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName));
});

describe('importTavernEntries', () => {
  it('uploads every resource before the Draft changes, then imports inline entries and attaches each resource', async () => {
    const { operations, structural } = structuralLog();
    const order: string[] = [];
    api.prepareEntryContent.mockImplementation(async ({ nativeJson }) => {
      order.push('upload');
      return prepared(JSON.parse(nativeJson).scriptName);
    });
    structural.mockImplementation(async (operation, mutate) => {
      order.push(operation);
      operations.push(operation);
      await mutate(1);
    });

    const failures = await importTavernEntries({
      draftId, mode: 'append', entries: [regex('a'), worldbook, regex('b')], existingEntryIds: [], structural,
    });

    expect(failures).toEqual([]);
    expect(order).toEqual(['upload', 'upload', 'import_draft_entries', 'attach_entry_content', 'attach_entry_content']);
    expect(api.importEntries).toHaveBeenCalledWith(expect.objectContaining({ mode: 'append', entries: [worldbook] }));
    expect(api.attachCreatedEntryContent.mock.calls.map(([input]) => input.prepared.uploadIntentId))
      .toEqual(['intent-a', 'intent-b']);
  });

  it('keeps created entries and returns the resources an append could not create', async () => {
    const { operations, structural } = structuralLog();
    const uploadError = new Error('upload failed');
    const attachError = new Error('attach failed');
    api.prepareEntryContent
      .mockImplementationOnce(async () => { throw uploadError; })
      .mockImplementation(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName));
    api.attachCreatedEntryContent
      .mockImplementationOnce(async () => { throw attachError; })
      .mockImplementation(async ({ expectedRevision }) => ({ draftId, entryId: 'entry', revision: expectedRevision + 1, status: 'attached' }));

    const failures = await importTavernEntries({
      draftId, mode: 'append', entries: [regex('a'), regex('b'), regex('c')], existingEntryIds: [], structural,
    });

    expect(failures.map(({ candidate, error }) => [candidate.content, error]))
      .toEqual([[expect.objectContaining({ scriptName: 'a' }), uploadError], [expect.objectContaining({ scriptName: 'b' }), attachError]]);
    expect(operations).toEqual(['attach_entry_content', 'attach_entry_content']);
    expect(api.importEntries).not.toHaveBeenCalled();
  });

  it('replaces existing entries with resources only by deleting them first', async () => {
    const { operations, structural } = structuralLog();
    await importTavernEntries({
      draftId, mode: 'replace', entries: [regex('a')], existingEntryIds: ['entry-1', 'entry-2'], structural,
    });
    expect(operations).toEqual(['delete_draft_entries', 'attach_entry_content']);
    expect(api.deleteEntries).toHaveBeenCalledWith({ draftId, expectedRevision: 1, entryIds: ['entry-1', 'entry-2'] });
  });

  it('changes nothing for a replacement unless every resource uploaded', async () => {
    const { structural } = structuralLog();
    api.prepareEntryContent
      .mockImplementationOnce(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName))
      .mockImplementationOnce(async () => { throw new Error('upload failed'); });

    await expect(importTavernEntries({
      draftId, mode: 'replace', entries: [regex('a'), regex('b')], existingEntryIds: ['entry-1'], structural,
    })).rejects.toThrow('upload failed');

    expect(structural).not.toHaveBeenCalled();
    expect(api.cancelEntryContentUpload).toHaveBeenCalledExactlyOnceWith('intent-a');
  });
});
