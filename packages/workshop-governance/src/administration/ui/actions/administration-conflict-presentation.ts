'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '../shared-messages';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { WIKI_REVISION_CONFLICT_CODE } from '@daoyuan/workshop-governance/administration/domain';

const conflictMessageKeys = {
  ADMIN_STATE_CONFLICT: 'conflictmessages.thePublisherStateChangedLoadTheLatestStateAnd',
  LAST_ACTIVE_ADMIN: 'conflictmessages.thisActionWouldRemoveTheLastActiveAdministratorAnd',
  MUTATION_ID_CONFLICT: 'conflictmessages.thisRequestIdentifierWasUsedByAnotherActionConfirm',
  PACKAGE_STATE_CONFLICT: 'conflictmessages.thePackageStateChangedLoadTheLatestStateAnd',
  RELEASE_STATE_CONFLICT: 'conflictmessages.theVersionStateChangedLoadTheLatestStateAnd',
  CLEANUP_STATE_CONFLICT: 'conflictmessages.cleanupStateChangedRefreshAndRetry',
  [WIKI_REVISION_CONFLICT_CODE]: 'conflictmessages.wikiEntryChangedReviewLatestSummary',
} as const satisfies Record<string, keyof typeof messages.en>;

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
