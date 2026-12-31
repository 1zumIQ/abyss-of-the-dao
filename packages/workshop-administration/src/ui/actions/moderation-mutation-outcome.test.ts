import { WORKSHOP_MUTATION_OUTCOME_MISMATCH } from '@daoyuan/workshop-client/shell/client-http';
import { describe, expect, it } from 'vitest';

import { assertModerationMutationOutcome } from './moderation-mutation-outcome';

const expected = Object.freeze({
  availability: 'yanked' as const,
  availabilityRevision: 4,
  availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
  mutationId: '019b1022-8a8e-7a86-96e8-3d458ac39701',
  packageId: 'dlc:daoyuan.snow',
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39702',
  releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39703',
});

const actual = Object.freeze({
  availability: 'yanked' as const,
  availabilityRevision: 5,
  availabilityUpdatedAt: '2026-07-19T00:00:00.001Z',
  changed: true,
  mutationId: expected.mutationId,
  packageId: expected.packageId,
  packageRecordId: expected.packageRecordId,
  releaseId: expected.releaseId,
});

describe('assertModerationMutationOutcome', () => {
  it('accepts only the exact next authority for the requested mutation', () => {
    expect(() => assertModerationMutationOutcome(expected, actual)).not.toThrow();
  });

  it.each([
    ['unchanged result', { changed: false }],
    ['other mutation', { mutationId: '019b1022-8a8e-7a86-96e8-3d458ac39704' }],
    ['other package record', { packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39705' }],
    ['other package', { packageId: 'dlc:daoyuan.rain' }],
    ['other release', { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39706' }],
    ['opposite availability', { availability: 'available' as const }],
    ['skipped revision', { availabilityRevision: 6 }],
    ['non-advancing time', { availabilityUpdatedAt: expected.availabilityUpdatedAt }],
    ['legacy authority', { availabilityRevision: null, availabilityUpdatedAt: null }],
  ])('rejects a valid-shaped %s as an unknown outcome', (_label, override) => {
    expect(() => assertModerationMutationOutcome(expected, {
      ...actual,
      ...override,
    })).toThrow(expect.objectContaining({
      code: WORKSHOP_MUTATION_OUTCOME_MISMATCH,
      outcomeUnknown: true,
    }));
  });
});
