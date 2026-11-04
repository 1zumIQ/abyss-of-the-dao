import 'server-only';

import {
  WorkshopAuthoringError,
  type WorkshopAuthoringErrorCode,
} from '@daoyuan/editor/domain/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_API_TRANSPORT_ERROR_STATUSES,
  workshopApiIdentityErrorCode,
} from '@/app/workshop/api/_lib/http';

export const workshopAuthoringErrorPresentation = {
  DRAFT_NOT_FOUND: { status: 404, message: 'The requested Workshop draft does not exist' },
  DRAFT_NOT_EDITABLE: { status: 409, message: 'The requested Workshop draft is not editable' },
  DRAFT_REVISION_CONFLICT: { status: 409, message: 'The Workshop draft revision is stale' },
  DRAFT_DATA_INVALID: { status: 503, message: 'The Workshop draft data is temporarily unavailable' },
  ENTRY_NOT_FOUND: { status: 404, message: 'The requested Workshop entry does not exist' },
  ENTRY_IDENTITY_CHANGED: { status: 409, message: 'A server-owned Workshop entry identity cannot be changed' },
  ENTRY_CONVERSION_INVALID: { status: 422, message: 'The Workshop entry cannot use the requested representation' },
  ENTRY_ORDER_INVALID: { status: 422, message: 'The Workshop entry ordering is invalid' },
  ENTRY_CONTENT_RESOURCE_REQUIRED: { status: 422, message: 'Regex and script content changes only through uploaded resources' },
  SCRIPT_AUTHORING_UNAVAILABLE: { status: 403, message: 'Script authoring is not available' },
  UPLOAD_INTENT_NOT_FOUND: { status: 404, message: 'The requested entry-content upload does not exist' },
  UPLOAD_INTENT_EXPIRED: { status: 410, message: 'The entry-content upload has expired' },
  UPLOAD_INTENT_STATE_CONFLICT: { status: 409, message: 'The entry-content upload is not ready to attach' },
  RELATION_TARGET_UNAVAILABLE: { status: 422, message: 'A requested Workshop relation target is unavailable' },
  STYLE_NOT_FOUND: { status: 404, message: 'The requested Workshop style does not exist' },
  STYLE_PATH_CONFLICT: { status: 409, message: 'The requested Workshop style path is already in use' },
  STYLE_ORDER_INVALID: { status: 422, message: 'The Workshop style ordering is invalid' },
  ASSET_NOT_FOUND: { status: 404, message: 'The requested Workshop draft asset does not exist' },
  ASSET_PATH_CONFLICT: { status: 409, message: 'The requested Workshop draft asset path is already in use' },
  ASSET_REFERENCE_PARSE_FAILED: { status: 422, message: 'The Workshop draft asset references could not be updated safely' },
  AUTHORING_SECTION_TOO_LARGE: { status: 413, message: 'The Workshop authoring section exceeds its content size limit' },
  MUTABLE_DRAFT_QUOTA_EXCEEDED: { status: 413, message: 'The Workshop unpublished content quota would be exceeded' },
  PACKAGE_NOT_FOUND: { status: 404, message: 'The requested Workshop package does not exist' },
  PACKAGE_RELEASE_NOT_FOUND: { status: 409, message: 'The Workshop package has no published release' },
  PACKAGE_RELEASE_DATA_INVALID: { status: 503, message: 'The Workshop release data is temporarily unavailable' },
  PACKAGE_WORKFLOW_ACTIVE: { status: 409, message: 'The Workshop package already has an active version workflow' },
  PACKAGE_ALREADY_PUBLISHED: { status: 409, message: 'A published Workshop package cannot be permanently deleted' },
  PACKAGE_SLUG_CONFLICT: { status: 409, message: 'The Workshop package slug is already in use' },
  CREATE_REQUEST_CONFLICT: { status: 409, message: 'The Workshop creation request identity is already in use' },
  PROFILE_USAGE_NOT_FOUND: { status: 503, message: 'The Workshop publisher usage data is temporarily unavailable' },
} as const satisfies Record<WorkshopAuthoringErrorCode, Readonly<{
  status: number;
  message: string;
}>>;

export function classifyWorkshopAuthoringError(error: unknown): Readonly<{
  code: WorkshopAuthoringErrorCode | 'AUTHENTICATION_REQUIRED' | 'FORBIDDEN' | 'SERVICE_UNAVAILABLE';
  status: number;
}> {
  if (error instanceof WorkshopAuthoringError) {
    return { code: error.code, status: workshopAuthoringErrorPresentation[error.code].status };
  }
  if (error instanceof WorkshopIdentityError) {
    const code = workshopApiIdentityErrorCode(error.code);
    if (code) return { code, status: WORKSHOP_API_TRANSPORT_ERROR_STATUSES[code] };
  }
  return { code: 'SERVICE_UNAVAILABLE', status: 503 };
}
