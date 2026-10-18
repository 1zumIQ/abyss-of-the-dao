import { describe, expect, it, vi } from 'vitest';

import {
  createWorkshopOperatorRoleGrantService,
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  type WorkshopOperatorRoleGrantPersistence,
  type WorkshopOperatorRoleGrantTarget,
} from './operator-role-grant';

const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetPublisherId = `pub_v1_${'a'.repeat(32)}`;
const mutationId = '0198a111-2222-7333-8444-555555555551';
const roleGrantId = '0198a111-2222-7333-8444-555555555552';
const occurredAt = new Date('2026-07-22T05:00:00.000Z');
const transaction = Object.freeze({ name: 'transaction' });

function target(
  overrides: Partial<WorkshopOperatorRoleGrantTarget> = {},
): WorkshopOperatorRoleGrantTarget {
  return Object.freeze({
    bootstrapCompleted: true,
    profileId: targetProfileId,
    publisherId: targetPublisherId,
    roles: [],
    securityRevision: 4,
    status: 'active',
    ...overrides,
  });
}

function persistence(
  inspected: WorkshopOperatorRoleGrantTarget | null,
): WorkshopOperatorRoleGrantPersistence<typeof transaction> {
  return {
    inspectRoleGrant: vi.fn(async () => inspected),
    grantRole: vi.fn(async (_transaction, record) => ({
      mutationId: record.mutationId,
      publisherId: record.publisherId,
      roles: ['moderator' as const],
      securityRevision: record.expectedSecurityRevision + 1,
      status: 'active' as const,
      occurredAt: record.createOccurredAt().toISOString(),
    })),
  };
}

describe('Workshop operator role grant service', () => {
  it('previews the exact resulting roles without allocating IDs or writing', async () => {
    const store = persistence(target({ roles: ['moderator'] }));
    const generateId = vi.fn(() => mutationId);
    const now = vi.fn(() => occurredAt);
    const service = createWorkshopOperatorRoleGrantService(store, generateId, now);

    await expect(service.grantRole(transaction, {
      apply: false,
      role: 'admin',
      targetPublisherId,
    })).resolves.toEqual({
      changed: false,
      mode: 'dry-run',
      mutationId: null,
      publisherId: targetPublisherId,
      reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
      role: 'admin',
      roles: ['moderator', 'admin'],
      securityRevision: 4,
      status: 'active',
    });
    expect(store.grantRole).not.toHaveBeenCalled();
    expect(generateId).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
  });

  it('applies a fixed-reason grant with generated audit and role identities', async () => {
    const store = persistence(target());
    const generatedIds = [mutationId, roleGrantId][Symbol.iterator]();
    const service = createWorkshopOperatorRoleGrantService(
      store,
      () => generatedIds.next().value!,
      () => occurredAt,
    );

    await expect(service.grantRole(transaction, {
      apply: true,
      role: 'moderator',
      targetPublisherId,
    })).resolves.toMatchObject({
      changed: true,
      mode: 'applied',
      mutationId,
      reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
    });
    expect(store.grantRole).toHaveBeenCalledTimes(1);
    const record = vi.mocked(store.grantRole).mock.calls[0]![1];
    expect(record).toMatchObject({
      expectedSecurityRevision: 4,
      mutationId,
      publisherId: targetPublisherId,
      reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
      role: 'moderator',
    });
    expect(record.createRoleGrantId()).toBe(roleGrantId);
    expect(record.createOccurredAt()).toEqual(occurredAt);
  });

  it('is idempotent when the requested role is already active', async () => {
    const store = persistence(target({ roles: ['admin'] }));
    const service = createWorkshopOperatorRoleGrantService(store);

    await expect(service.grantRole(transaction, {
      apply: true,
      role: 'admin',
      targetPublisherId,
    })).resolves.toMatchObject({
      changed: false,
      mode: 'unchanged',
      mutationId: null,
      roles: ['admin'],
    });
    expect(store.grantRole).not.toHaveBeenCalled();
  });

  it('requires both an existing target and a completed first-admin bootstrap', async () => {
    const missingStore = persistence(null);
    const missingService = createWorkshopOperatorRoleGrantService(missingStore);
    await expect(missingService.grantRole(transaction, {
      apply: false,
      role: 'admin',
      targetPublisherId,
    })).rejects.toMatchObject({ code: 'TARGET_PROFILE_NOT_FOUND' });

    const unbootstrappedStore = persistence(target({ bootstrapCompleted: false }));
    const unbootstrappedService = createWorkshopOperatorRoleGrantService(
      unbootstrappedStore,
    );
    await expect(unbootstrappedService.grantRole(transaction, {
      apply: false,
      role: 'admin',
      targetPublisherId,
    })).rejects.toMatchObject({ code: 'BOOTSTRAP_REQUIRED' });
    expect(missingStore.grantRole).not.toHaveBeenCalled();
    expect(unbootstrappedStore.grantRole).not.toHaveBeenCalled();
  });
});
