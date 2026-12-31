import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditorImportCandidate } from '@daoyuan/editor/domain/kinds';

import { DraftMutationRequestError } from '../../failures';
import { importTavernEntries } from './entry-import';

const api = vi.hoisted(() => ({
  cancelEntryContentUpload: vi.fn(async () => undefined),
  importEntries: vi.fn(),
  prepareEntryContent: vi.fn(),
}));
vi.mock('../../api/entries', () => ({ importEntries: api.importEntries }));
vi.mock('../../api/entry-content-upload', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/entry-content-upload')>(),
  cancelEntryContentUpload: api.cancelEntryContentUpload,
  prepareEntryContent: api.prepareEntryContent,
}));

const draftId = '019f7920-0000-7000-8000-000000000001';

function regex(name: string): EditorImportCandidate {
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
} as unknown as EditorImportCandidate;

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

function attachment(name: string) {
  return { uploadIntentId: `intent-${name}`, name, enabled: true, localId: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.importEntries.mockImplementation(async ({ expectedRevision }) => ({ revision: expectedRevision + 1, changed: true }));
  api.prepareEntryContent.mockImplementation(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName));
});

describe('importTavernEntries', () => {
  it('uploads every resource before the Draft changes, then imports and attaches them in one command', async () => {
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
      draftId, mode: 'append', entries: [regex('a'), worldbook, regex('b')], structural,
    });

    expect(failures).toEqual([]);
    expect(order).toEqual(['upload', 'upload', 'import_draft_entries']);
    expect(api.importEntries).toHaveBeenCalledExactlyOnceWith({
      draftId,
      expectedRevision: 1,
      mode: 'append',
      entries: [worldbook],
      resourceAttachments: [attachment('a'), attachment('b')],
    });
  });

  it('appends the resources it uploaded and returns those it could not upload', async () => {
    const { operations, structural } = structuralLog();
    const uploadError = new DraftMutationRequestError('upload failed');
    api.prepareEntryContent
      .mockImplementationOnce(async () => { throw uploadError; })
      .mockImplementation(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName));

    const failures = await importTavernEntries({
      draftId, mode: 'append', entries: [regex('a'), regex('b'), regex('c')], structural,
    });

    expect(failures.map(({ candidate, error }) => [candidate.content, error]))
      .toEqual([[expect.objectContaining({ scriptName: 'a' }), uploadError]]);
    expect(operations).toEqual(['import_draft_entries']);
    expect(api.importEntries).toHaveBeenCalledWith(expect.objectContaining({
      entries: [],
      resourceAttachments: [attachment('b'), attachment('c')],
    }));
  });

  it('replaces existing entries and attaches resources in a single structural command', async () => {
    const { operations, structural } = structuralLog();
    await importTavernEntries({ draftId, mode: 'replace', entries: [regex('a')], structural });
    expect(operations).toEqual(['import_draft_entries']);
    expect(api.importEntries).toHaveBeenCalledExactlyOnceWith({
      draftId, expectedRevision: 1, mode: 'replace', entries: [], resourceAttachments: [attachment('a')],
    });
  });

  it('cancels every upload when the import command is refused, leaving the Draft unchanged', async () => {
    const { structural } = structuralLog();
    const refused = new DraftMutationRequestError('upload intent expired');
    api.importEntries.mockRejectedValueOnce(refused);

    await expect(importTavernEntries({
      draftId, mode: 'replace', entries: [worldbook, regex('a'), regex('b')], structural,
    })).rejects.toBe(refused);

    expect(structural).toHaveBeenCalledOnce();
    expect((api.cancelEntryContentUpload.mock.calls as unknown as [string][]).map(([id]) => id)).toEqual(['intent-a', 'intent-b']);
  });

  it('changes nothing for a replacement unless every resource uploaded', async () => {
    const { structural } = structuralLog();
    api.prepareEntryContent
      .mockImplementationOnce(async ({ nativeJson }) => prepared(JSON.parse(nativeJson).scriptName))
      .mockImplementationOnce(async () => { throw new DraftMutationRequestError('upload failed'); });

    await expect(importTavernEntries({
      draftId, mode: 'replace', entries: [regex('a'), regex('b')], structural,
    })).rejects.toThrow('upload failed');

    expect(structural).not.toHaveBeenCalled();
    expect(api.cancelEntryContentUpload).toHaveBeenCalledExactlyOnceWith('intent-a');
  });
});
