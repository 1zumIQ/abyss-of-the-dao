import 'server-only';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

type WorkshopAdministrationAccessHttpErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND';

/**
 * Keeps authentication and authorization transport semantics consistent
 * across every administration API without exposing private profile state.
 */
export function workshopAdministrationAccessHttpErrorCode(
  error: unknown,
): WorkshopAdministrationAccessHttpErrorCode | null {
  if (!(error instanceof WorkshopIdentityError)) return null;
  switch (error.code) {
    case 'AUTHENTICATION_REQUIRED':
      return 'AUTHENTICATION_REQUIRED';
    case 'FORBIDDEN':
      return 'FORBIDDEN';
    case 'PROFILE_BANNED':
    case 'TARGET_PROFILE_NOT_FOUND':
      return 'NOT_FOUND';
    default:
      return null;
  }
}
