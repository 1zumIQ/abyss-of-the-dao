import { describe, expect, it } from 'vitest';

import { WorkshopMutationError } from '@/modules/shell/ui';

import { administrationConflictPresentation } from './administration-conflict-presentation';

describe('administrationConflictPresentation', () => {
  it.each([
    ['ADMIN_STATE_CONFLICT', '发布者状态已变化'],
    ['LAST_ACTIVE_ADMIN', '最后一名有效管理员'],
    ['MUTATION_ID_CONFLICT', '请求标识已被其他操作使用'],
    ['PACKAGE_STATE_CONFLICT', '内容包状态已变化'],
    ['RELEASE_STATE_CONFLICT', '版本状态已变化'],
  ] as const)('branches stable 409 code %s', (code, message) => {
    expect(administrationConflictPresentation(
      new WorkshopMutationError('server message', 409, code),
    )).toMatchObject({ code, message: expect.stringContaining(message) });
  });

  it('does not conflate an unknown 409 or a known code on another status', () => {
    expect(administrationConflictPresentation(
      new WorkshopMutationError('unknown', 409, 'UNKNOWN_CONFLICT'),
    )).toBeNull();
    expect(administrationConflictPresentation(
      new WorkshopMutationError('wrong status', 503, 'ADMIN_STATE_CONFLICT'),
    )).toBeNull();
    expect(administrationConflictPresentation(
      new WorkshopMutationError('inherited property', 409, '__proto__'),
    )).toBeNull();
  });
});
