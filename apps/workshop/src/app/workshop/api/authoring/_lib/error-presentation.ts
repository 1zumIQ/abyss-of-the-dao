import 'server-only';

import {
  WorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
  type WorkshopAuthoringErrorCode,
} from '@daoyuan/editor/domain/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_API_TRANSPORT_ERROR_STATUSES,
  workshopApiIdentityErrorCode,
} from '@/app/workshop/api/_lib/http';

export function classifyWorkshopAuthoringError(error: unknown): Readonly<{
  code: WorkshopAuthoringErrorCode | 'AUTHENTICATION_REQUIRED' | 'FORBIDDEN' | 'SERVICE_UNAVAILABLE';
  status: number;
}> {
  try {
    if (error instanceof WorkshopAuthoringError) {
      return { code: error.code, status: workshopAuthoringErrorPresentation[error.code].status };
    }
    if (error instanceof WorkshopIdentityError) {
      const code = workshopApiIdentityErrorCode(error.code);
      if (code) return { code, status: WORKSHOP_API_TRANSPORT_ERROR_STATUSES[code] };
    }
  } catch {
    // A hostile value (a Proxy whose prototype trap throws) fails closed like any unknown error.
  }
  return { code: 'SERVICE_UNAVAILABLE', status: 503 };
}
