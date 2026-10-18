'use client';

import { WorkshopMutationError } from '@/modules/shell/ui';

const conflictMessages = Object.freeze({
  ADMIN_STATE_CONFLICT: '发布者状态已变化，请读取最新状态后重新确认。',
  LAST_ACTIVE_ADMIN: '该操作会移除最后一名有效管理员，系统已拒绝；请先保留或授予另一名管理员。',
  MUTATION_ID_CONFLICT: '请求标识已被其他操作使用，请重新确认后再次提交。',
  PACKAGE_STATE_CONFLICT: '内容包状态已变化，请读取最新状态后重新确认。',
  RELEASE_STATE_CONFLICT: '版本状态已变化，请读取最新状态后重新确认。',
} as const);

export type AdministrationConflictCode = keyof typeof conflictMessages;

export function administrationConflictPresentation(
  error: unknown,
): Readonly<{
  code: AdministrationConflictCode;
  message: string;
}> | null {
  if (
    !(error instanceof WorkshopMutationError)
    || error.status !== 409
    || error.code === null
    || !Object.hasOwn(conflictMessages, error.code)
  ) {
    return null;
  }
  const code = error.code as AdministrationConflictCode;
  return Object.freeze({ code, message: conflictMessages[code] });
}
