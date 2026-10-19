import { describe, expect, it } from 'vitest';

import { parseCleanupAdministrationQueries } from './cleanup-query';

const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac39602';

describe('Workshop cleanup administration page query', () => {
  it('keeps all three lane cursors independent', () => {
    const parsed = parseCleanupAdministrationQueries({
      uploadCursorPlannedAt: '2026-08-16T01:00:00.000Z',
      uploadCursorId: uploadIntentId,
      privateObjectCursorPlannedAt: '2026-08-16T02:00:00.000Z',
      privateObjectCursorId: privateObjectId,
    });
    expect(parsed?.uploads.cursor).toEqual({
      plannedAt: '2026-08-16T01:00:00.000Z',
      uploadIntentId,
    });
    expect(parsed?.privateObjects.cursor).toEqual({
      plannedAt: '2026-08-16T02:00:00.000Z',
      privateObjectId,
    });
    expect(parsed?.publications.cursor).toBeNull();
  });

  it('rejects duplicate, partial, and unknown cursor input', () => {
    expect(parseCleanupAdministrationQueries({
      uploadCursorId: uploadIntentId,
    })).toBeNull();
    expect(parseCleanupAdministrationQueries({
      privateObjectCursorId: [privateObjectId, privateObjectId],
    })).toBeNull();
    expect(parseCleanupAdministrationQueries({ kind: 'asset_gc' })).toBeNull();
  });
});
