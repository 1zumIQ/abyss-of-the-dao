'use client';
import { localize, type Locale, type LocalizedText } from '@daoyuan/i18n/core';
import { useLocale } from '@daoyuan/i18n/react';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import {
  presentWorkshopMutationFailure,
  workshopDataFailureDetails,
  type WorkshopProjectionRefresh,
} from '@daoyuan/workshop-client/shell/client-http';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { administrationConflictPresentation } from './administration-conflict-presentation';

export type AdministrationNoticeState = Readonly<{
  tone: 'success' | 'error';
  text: LocalizedText;
  error?: unknown;
  details?: WorkshopFailureDetailsData | null;
}>;

/** A committed command's notice: its own words once the view reloaded, otherwise the failed reload with its details. */
export function reloadedAdministrationNotice(
  reloaded: WorkshopProjectionRefresh,
  committed: AdministrationNoticeState,
  { reloadFailed, report }: Readonly<{ reloadFailed: LocalizedText; report: WorkshopRequestReport }>,
): AdministrationNoticeState {
  return reloaded.ok ? committed : {
    tone: 'error',
    text: reloadFailed,
    details: { ...workshopDataFailureDetails(reloaded.error), committedAction: report.operation },
  };
}

export function resolveAdministrationMessage(text: LocalizedText, locale: Locale, error?: unknown): string {
  return administrationConflictPresentation(error, locale)?.message
    ?? presentWorkshopMutationFailure(error, localize(text, locale), locale);
}

export function AdministrationNotice({ notice }: Readonly<{ notice: AdministrationNoticeState | null }>) {
  const { locale } = useLocale();
  if (!notice) return null;
  const message = resolveAdministrationMessage(notice.text, locale, notice.error);
  return <>
    <p aria-live="polite" className="c-feedback-text" data-tone={notice.tone}>{message}</p>
    {notice.details ? <FailureDetails {...notice.details} /> : null}
  </>;
}
