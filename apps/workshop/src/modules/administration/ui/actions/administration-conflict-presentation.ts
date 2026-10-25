'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/administration/ui/messages';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

function getConflictmessages(locale: Locale = DEFAULT_LOCALE) {
  return Object.freeze({
  ADMIN_STATE_CONFLICT: translate(messages, locale, "conflictmessages.thePublisherStateChangedLoadTheLatestStateAnd"),
  LAST_ACTIVE_ADMIN: translate(messages, locale, "conflictmessages.thisActionWouldRemoveTheLastActiveAdministratorAnd"),
  MUTATION_ID_CONFLICT: translate(messages, locale, "conflictmessages.thisRequestIdentifierWasUsedByAnotherActionConfirm"),
  PACKAGE_STATE_CONFLICT: translate(messages, locale, "conflictmessages.thePackageStateChangedLoadTheLatestStateAnd"),
  RELEASE_STATE_CONFLICT: translate(messages, locale, "conflictmessages.theVersionStateChangedLoadTheLatestStateAnd"),
} as const);
}



export type AdministrationConflictCode = keyof ReturnType<typeof getConflictmessages>;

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
    || !Object.hasOwn(getConflictmessages(locale), error.code)
  ) {
    return null;
  }
  const code = error.code as AdministrationConflictCode;
  return Object.freeze({ code, message: getConflictmessages(locale)[code] });
}
