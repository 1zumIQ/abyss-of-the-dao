import { describe, expect, it, jest } from '@jest/globals';

import { WorkshopAuthoringError } from '@/modules/authoring/domain';

import type { WorkshopAuthoringPersistence } from './persistence';
import { createWorkshopAuthoringService } from './service';

const ids = [
  '01890d57-02d8-7cc1-98a1-123456789abc',
  '01890d57-02d8-7cc1-98a1-123456789abd',
  '01890d57-02d8-7cc1-98a1-123456789abe',
] as const;
const profileId = ids[0];
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const draft = {
  version: '',
  displayName: '',
  summary: '',
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
};

function persistenceWith(
  overrides: Partial<WorkshopAuthoringPersistence> = {},
): WorkshopAuthoringPersistence {
  return {
    createPackageDraft: jest.fn<WorkshopAuthoringPersistence['createPackageDraft']>(async (record) => ({
      ok: true as const,
      value: {
        packageRecordId: record.packageRecordId,
        packageId: `mod:${publisherId}.snow`,
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0 as const,
      },
    })),
    saveDraft: jest.fn<WorkshopAuthoringPersistence['saveDraft']>(async (record) => ({
      ok: true as const,
      value: {
        draftId: record.input.draftId,
        revision: record.input.expectedRevision + 1,
        changed: true,
        payloadBytes: record.encodedDraft.payloadBytes,
      },
    })),
    ...overrides,
  };
}

describe('Workshop authoring service', () => {
  it('generates all aggregate identities on the server', async () => {
    const persistence = persistenceWith();
    const generateId = jest.fn<() => string>()
      .mockReturnValueOnce(ids[0])
      .mockReturnValueOnce(ids[1])
      .mockReturnValueOnce(ids[2]);
    const service = createWorkshopAuthoringService(persistence, generateId);

    await expect(service.createPackageDraft({
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId,
      createdByProfileId: profileId,
      draft,
    })).resolves.toMatchObject({
      packageRecordId: ids[0],
      workItemId: ids[1],
      draftId: ids[2],
      revision: 0,
    });
    expect(persistence.createPackageDraft).toHaveBeenCalledWith(expect.objectContaining({
      encodedDraft: expect.objectContaining({
        contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        payloadBytes: expect.any(Number),
      }),
    }));
  });

  it('maps stable persistence failures without exposing database errors', async () => {
    const persistence = persistenceWith({
      saveDraft: jest.fn<WorkshopAuthoringPersistence['saveDraft']>(async () => ({
        ok: false as const,
        code: 'DRAFT_REVISION_CONFLICT' as const,
      })),
    });
    const service = createWorkshopAuthoringService(persistence);

    await expect(service.saveDraft({
      draftId: ids[2],
      expectedRevision: 3,
      updatedByProfileId: profileId,
      draft,
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringError',
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('rejects invalid input before persistence', async () => {
    const persistence = persistenceWith();
    const service = createWorkshopAuthoringService(persistence);

    await expect(service.saveDraft({
      draftId: ids[2],
      expectedRevision: -1,
      updatedByProfileId: profileId,
      draft,
    })).rejects.toBeDefined();
    expect(persistence.saveDraft).not.toHaveBeenCalled();
  });
});
