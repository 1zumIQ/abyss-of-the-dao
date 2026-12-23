'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '../shared-messages';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import {
  WIKI_REVISION_CONFLICT_CODE,
  type WorkshopCleanupAdministrationErrorCode,
} from '@daoyuan/workshop-administration/domain';
import type { WorkshopPublisherAdministrationErrorCode } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopModerationErrorCode,
  WorkshopReleaseModerationErrorCode,
} from '@daoyuan/workshop-governance/moderation/domain';

/** Every code an administration command can be refused with, so a renamed one fails to compile here. */
type AdministrationErrorCode =
  | WorkshopPublisherAdministrationErrorCode
  | WorkshopModerationErrorCode
  | WorkshopReleaseModerationErrorCode
  | WorkshopCleanupAdministrationErrorCode
  | typeof WIKI_REVISION_CONFLICT_CODE;

const conflictMessageKeys = {
  ADMIN_STATE_CONFLICT: 'conflictmessages.thePublisherStateChangedLoadTheLatestStateAnd',
  LAST_ACTIVE_ADMIN: 'conflictmessages.thisActionWouldRemoveTheLastActiveAdministratorAnd',
  MUTATION_ID_CONFLICT: 'conflictmessages.thisRequestIdentifierWasUsedByAnotherActionConfirm',
  PACKAGE_STATE_CONFLICT: 'conflictmessages.thePackageStateChangedLoadTheLatestStateAnd',
  RELEASE_STATE_CONFLICT: 'conflictmessages.theVersionStateChangedLoadTheLatestStateAnd',
  CLEANUP_STATE_CONFLICT: 'conflictmessages.cleanupStateChangedRefreshAndRetry',
  [WIKI_REVISION_CONFLICT_CODE]: 'conflictmessages.wikiEntryChangedReviewLatestSummary',
} as const satisfies Partial<Record<AdministrationErrorCode, keyof typeof messages.en>>;

export type AdministrationConflictCode = keyof typeof conflictMessageKeys;

export function administrationConflictPresentation(
  error: unknown, locale: Locale = DEFAULT_LOCALE,
): Readonly<{
  code: AdministrationConflictCode;
  message: string;
}> | null {
  if (
    !(error instanceof WorkshopMutationError)
    || error.status !== 409
    || error.code === null
    || !Object.hasOwn(conflictMessageKeys, error.code)
  ) {
    return null;
  }
  const code = error.code as AdministrationConflictCode;
  return Object.freeze({ code, message: translate(messages, locale, conflictMessageKeys[code]) });
}
