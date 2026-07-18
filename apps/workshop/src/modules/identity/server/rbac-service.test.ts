import { WorkshopIdentityError } from '@/modules/identity/domain';
import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopRbacPersistence } from './rbac-persistence';
import { createWorkshopRbacService } from './rbac-service';

const actorProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const roleGrantId = '01890d57-02d8-7cc1-98a1-123456789abe';
const auditEventId = '01890d57-02d8-7cc1-98a1-123456789abf';
const targetPublisherId = `pub_v1_${'a'.repeat(32)}`;
const occurredAt = new Date('2026-07-18T08:00:00.000Z');

function createPersistence(
  overrides: Partial<WorkshopRbacPersistence> = {},
): WorkshopRbacPersistence {
  return {
    grantRole: jest.fn(async () => ({
      ok: true as const,
      value: {
        targetProfileId,
        role: 'moderator' as const,
        roleGrantId,
        changed: true,
      },
    })),
    revokeRole: jest.fn(async () => ({
      ok: true as const,
      value: {
        targetProfileId,
        role: 'moderator' as const,
        roleGrantId,
        changed: true,
      },
    })),
    setProfileStatus: jest.fn(async () => ({
      ok: true as const,
      value: { targetProfileId, status: 'banned' as const, changed: true },
    })),
    bootstrapAdmin: jest.fn(async () => ({
      ok: true as const,
      value: { targetProfileId, roleGrantId },
    })),
    ...overrides,
  };
}

describe('Workshop RBAC service', () => {
  it('validates strict role inputs and supplies validated UUIDv7 audit identities', async () => {
    const persistence = createPersistence();
    const generatedIds = [roleGrantId, auditEventId][Symbol.iterator]();
    const service = createWorkshopRbacService(
      persistence,
      () => generatedIds.next().value!,
      () => occurredAt,
    );

    await expect(service.grantRole({
      actorProfileId,
      targetPublisherId,
      role: 'moderator',
    })).resolves.toMatchObject({ changed: true });
    expect(persistence.grantRole).toHaveBeenCalledWith({
      actorProfileId,
      targetPublisherId,
      role: 'moderator',
      roleGrantId,
      auditEventId,
      occurredAt,
    });
  });

  it('rejects unknown input fields before persistence', async () => {
    const persistence = createPersistence();
    const service = createWorkshopRbacService(persistence);

    await expect(service.setProfileStatus({
      actorProfileId,
      targetPublisherId,
      status: 'banned',
      trustedByClient: true,
    })).rejects.toMatchObject({ name: 'ZodError' });
    expect(persistence.setProfileStatus).not.toHaveBeenCalled();
  });

  it('maps persistence authorization failures to identity errors', async () => {
    const persistence = createPersistence({
      grantRole: jest.fn(async () => ({ ok: false as const, code: 'PROFILE_BANNED' as const })),
    });
    const service = createWorkshopRbacService(persistence);

    await expect(service.grantRole({
      actorProfileId,
      targetPublisherId,
      role: 'admin',
    })).rejects.toMatchObject({
      name: 'WorkshopIdentityError',
      code: 'PROFILE_BANNED',
    } satisfies Partial<WorkshopIdentityError>);
  });
});
