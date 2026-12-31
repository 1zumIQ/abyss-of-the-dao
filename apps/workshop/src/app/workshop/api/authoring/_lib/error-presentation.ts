import 'server-only';

import { WorkshopAuthoringError, type WorkshopAuthoringErrorCode } from '@daoyuan/editor/domain/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { workshopApiIdentityErrorCode } from '@/app/workshop/api/_lib/http';

/** The code an authoring failure answers with; the area's error table owns its status and message. */
export function classifyWorkshopAuthoringError(
  error: unknown,
): WorkshopAuthoringErrorCode | 'AUTHENTICATION_REQUIRED' | 'FORBIDDEN' | 'SERVICE_UNAVAILABLE' {
  try {
    if (error instanceof WorkshopAuthoringError) return error.code;
    if (error instanceof WorkshopIdentityError) {
      return workshopApiIdentityErrorCode(error.code) ?? 'SERVICE_UNAVAILABLE';
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A hostile value (a Proxy whose prototype trap throws) fails closed to the unavailable answer below like any unknown error.
  } catch {}
  return 'SERVICE_UNAVAILABLE';
}
