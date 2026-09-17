import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { workshopSecurityAuditCodec } from './audit';

/**
 * Frozen bytes of the release-revision v1 security audit writers; the audit
 * codec is single-version, so the fixtures pin the current reader against
 * both shipped action branches.
 */
const frozenRoleGrantAuditV1 = '{"schemaVersion":1,"data":{"action":"role_granted","role":"moderator","roleGrantId":"019b1022-8a8e-7a86-96e8-3d458ac33001","subjectProfileId":"019b1022-8a8e-7a86-96e8-3d458ac33002"}}';

const frozenStatusAuditV1 = '{"schemaVersion":1,"data":{"action":"profile_status_changed","previousStatus":"active","nextStatus":"banned","subjectProfileId":"019b1022-8a8e-7a86-96e8-3d458ac33002"}}';

describe('Workshop security audit codec', () => {
  it('reads the shipped frozen role-grant audit bytes at the current reader', () => {
    expect(decodeFrozenBytes(workshopSecurityAuditCodec, frozenRoleGrantAuditV1).data).toEqual({
      action: 'role_granted',
      role: 'moderator',
      roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac33001',
      subjectProfileId: '019b1022-8a8e-7a86-96e8-3d458ac33002',
    });
  });

  it('reads the shipped frozen status-change audit bytes at the current reader', () => {
    expect(decodeFrozenBytes(workshopSecurityAuditCodec, frozenStatusAuditV1).data).toEqual({
      action: 'profile_status_changed',
      previousStatus: 'active',
      nextStatus: 'banned',
      subjectProfileId: '019b1022-8a8e-7a86-96e8-3d458ac33002',
    });
  });

  it('fails closed on a future audit envelope version', () => {
    expect(workshopSecurityAuditCodec.safeDecode({
      schemaVersion: 2,
      data: { action: 'role_granted' },
    }).success).toBe(false);
  });
});
