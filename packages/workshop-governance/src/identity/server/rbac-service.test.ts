import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopAdminBootstrapPersistence } from './rbac-persistence';
import { createWorkshopAdminBootstrapService } from './rbac-service';

const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const roleGrantId = '01890d57-02d8-7cc1-98a1-123456789abe';
const auditEventId = '01890d57-02d8-7cc1-98a1-123456789abf';
const targetPublisherId = `pub_v1_${'a'.repeat(32)}`;
const occurredAt = new Date('2026-07-18T08:00:00.000Z');

function createPersistence(
  overrides: Partial<WorkshopAdminBootstrapPersistence> = {},
): WorkshopAdminBootstrapPersistence {
  return {
    inspectBootstrapAdmin: vi.fn(async () => ({
      ok: true as const,
      value: { targetProfileId },
    })),
    bootstrapAdmin: vi.fn(async () => ({
      ok: true as const,
      value: { targetProfileId, roleGrantId },
    })),
    ...overrides,
  };
}

describe('Workshop RBAC service', () => {
  it('validates bootstrap input and supplies validated UUIDv7 audit identities', async () => {
    const persistence = createPersistence();
    const generatedIds = [roleGrantId, auditEventId][Symbol.iterator]();
    const service = createWorkshopAdminBootstrapService(
      persistence,
      () => generatedIds.next().value!,
      () => occurredAt,
    );

    await expect(service.bootstrapAdmin({ targetPublisherId }))
      .resolves.toEqual({ targetProfileId, roleGrantId });
    expect(persistence.bootstrapAdmin).toHaveBeenCalledWith({
      targetPublisherId,
      roleGrantId,
      auditEventId,
      occurredAt,
    });
  });

  it('rejects unknown bootstrap input fields before persistence', async () => {
    const persistence = createPersistence();
    const service = createWorkshopAdminBootstrapService(persistence);

    await expect(service.bootstrapAdmin({
      targetPublisherId,
      trustedByClient: true,
    })).rejects.toMatchObject({ name: 'ZodError' });
    expect(persistence.bootstrapAdmin).not.toHaveBeenCalled();
  });

  it('maps bootstrap persistence failures to identity errors', async () => {
    const persistence = createPersistence({
      bootstrapAdmin: vi.fn(async () => ({
        ok: false as const,
        code: 'PROFILE_BANNED' as const,
      })),
    });
    const service = createWorkshopAdminBootstrapService(persistence);

    await expect(service.bootstrapAdmin({ targetPublisherId })).rejects.toMatchObject({
      name: 'WorkshopIdentityError',
      code: 'PROFILE_BANNED',
    } satisfies Partial<WorkshopIdentityError>);
  });
});
