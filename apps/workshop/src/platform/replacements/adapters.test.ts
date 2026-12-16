import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  createWorkshopEditorReplacementOriginalReader,
  createWorkshopSubmissionReplacementOriginalReader,
  createWorkshopValidationReplacementOriginalReader,
} from './adapters';
import type { WorkshopReplacementOriginalReader, WorkshopReplacementOriginalResult } from './originals';

const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.creator' } as const;
const content = { scriptName: 'Creator', findRegex: '/a/g' };
const transaction = {} as WorkshopDatabaseTransaction;

function reader(result: WorkshopReplacementOriginalResult): WorkshopReplacementOriginalReader {
  return {
    read: vi.fn(async () => result),
    listTargets: vi.fn(async () => ({
      status: 'unavailable' as const,
      reason: 'owner-version-unavailable' as const,
      detail: 'Core 9.9.9 is not a published card version',
    })),
  };
}

const available: WorkshopReplacementOriginalResult = { status: 'available', kind: 'regex', ownerVersion: '5.2.0', content };
const missing: WorkshopReplacementOriginalResult = {
  status: 'unavailable',
  reason: 'target-missing',
  detail: 'daoyuan.core@5.2.0 entry daoyuan.regex.creator does not exist',
};

describe('editor replacement original port', () => {
  it('reads available releases only and keeps the reason, not the detail', async () => {
    const originals = reader(missing);
    const port = createWorkshopEditorReplacementOriginalReader(originals);

    await expect(port.read(transaction, { target, ownerVersion: '5.2.0' }))
      .resolves.toEqual({ status: 'unavailable', reason: 'target-missing' });
    expect(originals.read).toHaveBeenCalledExactlyOnceWith({ target, ownerVersion: '5.2.0', releases: 'available' });
    await expect(port.listTargets(transaction, { ownerId: 'daoyuan.core', ownerVersion: '9.9.9' }))
      .resolves.toEqual({ status: 'unavailable', reason: 'owner-version-unavailable' });
  });

  it('answers an available original with its kind and content', async () => {
    const port = createWorkshopEditorReplacementOriginalReader(reader(available));

    await expect(port.read(transaction, { target, ownerVersion: '5.2.0' }))
      .resolves.toEqual({ status: 'available', kind: 'regex', content });
  });
});

describe('validation replacement original port', () => {
  it('supplies the original with its exact owner version', async () => {
    const port = createWorkshopValidationReplacementOriginalReader(reader(available));

    await expect(port({ target, ownerVersion: '5.2.0' }))
      .resolves.toEqual({ kind: 'regex', ownerVersion: '5.2.0', content });
  });

  it('states why an original can never be supplied and rethrows a failed read', async () => {
    await expect(createWorkshopValidationReplacementOriginalReader(reader(missing))({ target, ownerVersion: '5.2.0' }))
      .resolves.toEqual({ unavailable: missing.status === 'unavailable' ? missing.detail : '' });
    const failing = { ...reader(available), read: async () => { throw new Error('fetch failed'); } };
    await expect(createWorkshopValidationReplacementOriginalReader(failing)({ target, ownerVersion: '5.2.0' }))
      .rejects.toThrow('fetch failed');
  });
});

describe('Review and Script Review replacement original port', () => {
  const submissionId = '01890d57-02d8-7cc1-98a1-123456789abf';
  const otherTarget = { packageId: 'dlc:daoyuan.winter', entryId: 'entry_regex' } as const;
  // As validation lists them: by target, highest owner version first.
  const requests = [
    { target, ownerVersion: '5.3.0' },
    { target, ownerVersion: '5.2.0' },
    { target: otherTarget, ownerVersion: '1.0.0' },
  ];

  it('reads the newest owner version the frozen snapshot chose, yanked releases included', async () => {
    const originals = reader({ ...available, ownerVersion: '5.3.0' } as WorkshopReplacementOriginalResult);
    const readRequests = vi.fn(async () => requests);
    const port = createWorkshopSubmissionReplacementOriginalReader(originals, readRequests);

    await expect(port({ submissionId, target, ownerRange: '>=5.2.0' }))
      .resolves.toEqual({ status: 'available', ownerVersion: '5.3.0', content });
    expect(readRequests).toHaveBeenCalledExactlyOnceWith(submissionId);
    expect(originals.read).toHaveBeenCalledExactlyOnceWith({ target, ownerVersion: '5.3.0', releases: 'listed' });

    await port({ submissionId, target: otherTarget, ownerRange: '^1.0.0' });
    expect(originals.read).toHaveBeenLastCalledWith({ target: otherTarget, ownerVersion: '1.0.0', releases: 'listed' });
  });

  it('answers unavailable when the snapshot admits no owner version or the original is missing', async () => {
    const originals = reader(missing);
    const port = createWorkshopSubmissionReplacementOriginalReader(originals, async () => requests);

    await expect(port({ submissionId, target: { ...target, entryId: 'daoyuan.regex.other' }, ownerRange: '*' }))
      .resolves.toEqual({ status: 'unavailable' });
    expect(originals.read).not.toHaveBeenCalled();
    await expect(port({ submissionId, target, ownerRange: '*' })).resolves.toEqual({ status: 'unavailable' });
  });
});
