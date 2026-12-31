'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { presentAuthoringValidationFailure } from '../failures';


import { Badge } from '@daoyuan/ui/badge';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { severityBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { Button } from '@daoyuan/ui/button';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';

import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import {
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import {
  WorkshopSideDrawerContent,
  WorkshopSideDrawerDescription,
  WorkshopSideDrawerTitle,
} from '@daoyuan/workshop-client/shell/WorkshopSideDrawer';
import { SideDrawer, SideDrawerTrigger } from '@daoyuan/ui/side-drawer';

import { getEditorSections, editorSectionForLocator, validationLocatorPath } from '../routes';
import { useDraftCoordinatorSelector } from '../state';
import { useAuthoringValidation, type AuthoringIssue } from './AuthoringIssues';
import { LoadMoreFindingsButton } from './LoadMoreFindingsButton';
import {
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from './authoring-validation-state';
import { locatorLinkLabel } from './issue-presentation';



function IssuesIcon() {
  return (
    <svg
      className="c-ed-topbar__issues-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 4.75v3.5m0 2.5h.01"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CompactIssuesIndicator({
  count,
  mobileShell,
  unavailable,
}: {
  count: number;
  mobileShell: boolean;
  unavailable: boolean;
}) {
  const translateCopy = useTranslations(messages);
  if (mobileShell) {
    return (
      <>
        <IssuesIcon />
        {count > 0 ? (
          <Badge
            variant="secondary"
            className="c-mobile-topbar__action-badge"
            aria-hidden="true"
          >
            {count}
          </Badge>
        ) : null}
      </>
    );
  }

  return (
    <>
      <IssuesIcon />
      <span className="c-ed-topbar__issues-value" aria-hidden="true">
        {count > 0 ? count : null}
        <span className="c-ed-topbar__issues-label">
          {count > 0
            ? translateCopy("compactissuesindicator.issues")
            : unavailable
              ? translateCopy("compactissuesindicator.checksUnavailable")
              : translateCopy("compactissuesindicator.noIssues")}
        </span>
      </span>
    </>
  );
}

function validationStatus(
  validation: AuthoringValidationView | null,
  unavailable: boolean,
  currentRevision: number, locale: Locale = DEFAULT_LOCALE,
): string {
  if (unavailable) return translate(messages, locale, "validationstatus.resultsUnavailable");
  if (!validation) return translate(messages, locale, "validationstatus.aFullCheckHasNotBeenRunYet");
  if (validation.purpose === 'submission_evidence') return translate(messages, locale, "validationstatus.checksAtSubmissionReadOnly");
  if (validation.status === 'queued') return translate(messages, locale, "validationstatus.waitingForChecks");
  if (validation.status === 'running') return translate(messages, locale, "validationstatus.checking");
  if (validation.status === 'failed') {
    return presentAuthoringValidationFailure(validation.failure.code, locale);
  }
  if (isAuthoringValidationStale(validation, currentRevision)) return translate(messages, locale, "validationstatus.contentChangedCheckAgain");
  return validation.summary.gate === 'passed' ? translate(messages, locale, "validationstatus.currentContentPassedChecks") : translate(messages, locale, "validationstatus.currentContentHasIssues");
}

function IssueRow({ draftId, issue, onNavigate }: { draftId: string; issue: AuthoringIssue; onNavigate(): void }) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const SEVERITY_COPY = { error: translateCopy("severityCopy.error"), warning: translateCopy("severityCopy.warning"), info: translateCopy("severityCopy.notice") } as const;
  const where = locatorLinkLabel(issue.locator, locale);
  const target = issue.locator.target.kind;
  return (
    <li className="c-ed-issues__item" data-issue-code={issue.code}>
      <div className="c-ed-issues__meta">
        <Badge variant={severityBadgeVariant(issue.severity)}>
          {SEVERITY_COPY[issue.severity]}
        </Badge>
        {issue.source === 'review' ? <Badge variant="outline">{translateCopy("issuerow.manualReview")}</Badge> : null}
        {!issue.currentForFields && issue.source === 'validation' ? (
          <Badge variant="outline">{translateCopy("issuerow.resultsExpired")}</Badge>
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="c-ed-issues__where" tabIndex={0}>{where}</span>
          </TooltipTrigger>
          <TooltipContent side="top" align="start">{where}</TooltipContent>
        </Tooltip>
        <NavigationLink
          className="c-ed-issues__link"
          href={validationLocatorPath(draftId, issue.locator)}
          aria-label={translateCopy("issuerow.goTo", { value1: where })}
          onClick={onNavigate}
        >
          {target === 'entry' ? translateCopy("issuerow.goToEntry") : target === 'asset' ? translateCopy("issuerow.goToImage") : translateCopy("issuerow.goToPlace")}
          <ChevronRight aria-hidden="true" />
        </NavigationLink>
      </div>
      <p className="c-ed-issues__message">{issue.message}</p>
    </li>
  );
}

/** "1 issue" or "N issues", for the drawer trigger and the section nav counts. */
export function issueCountLabel(count: number, locale: Locale = DEFAULT_LOCALE): string {
  return count === 1
    ? translate(messages, locale, "authoringissuesdrawer.issuesOne")
    : translate(messages, locale, "authoringissuesdrawer.issues", { value1: String(count) });
}

/** Severity tallies for the drawer header, errors first. */
function issueTallies(issues: readonly AuthoringIssue[]) {
  return (['error', 'warning', 'info'] as const)
    .map((severity) => ({ severity, count: issues.filter((issue) => issue.severity === severity).length }))
    .filter(({ count }) => count > 0);
}

export interface AuthoringIssuesDrawerProps {
  draftId: string;
  /** Trigger presentation for the editor sidebar, tablet toolbar, or shared mobile shell. */
  appearance?: 'default' | 'compact' | 'mobile-shell';
}

/** Issue-count trigger and right-side drawer group findings by editor section. */
export function AuthoringIssuesDrawer({
  draftId,
  appearance = 'default',
}: AuthoringIssuesDrawerProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const mobileShell = appearance === 'mobile-shell';
  const compact = appearance !== 'default';
  const [open, setOpen] = useState(false);
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const {
    issues,
    validation,
    validationUnavailable,
    findings,
    nextOffset,
    totalFindings,
    loadingMore,
    loadError,
    loadErrorDetails,
    loadMoreFindings,
    retryFindings,
  } = useAuthoringValidation();
  const checksUnavailable = validationUnavailable || loadError !== null;
  const stale = isAuthoringValidationStale(validation, revision);
  const triggerLabel = issues.length > 0
    ? issueCountLabel(issues.length, locale)
    : checksUnavailable
      ? translateCopy("compactissuesindicator.checksUnavailable")
      : translateCopy("compactissuesindicator.noIssues");
  const triggerClassName = mobileShell
    ? 'c-mobile-topbar__action c-ed-mobile-chrome__issues'
    : compact
      ? 'c-ed-topbar__issues'
      : 'c-ed-issues-trigger';
  const triggerSize = mobileShell ? 'icon' : compact ? 'sm' : 'default';
  const groups = useMemo(
    () => getEditorSections(locale)
      .map((section) => ({
        section,
        items: issues.filter((issue) => editorSectionForLocator(issue.locator) === section.id),
      }))
      .filter((group) => group.items.length > 0),
    [issues, locale],
  );

  const tallies = useMemo(() => issueTallies(issues), [issues]);

  return (
    <SideDrawer open={open} onOpenChange={setOpen} swipeDirection="right">
      <SideDrawerTrigger
        disabled={issues.length === 0 && !checksUnavailable}
        render={(
          <Button
            type="button"
            variant={compact ? 'ghost' : 'outline'}
            size={triggerSize}
            className={triggerClassName}
            aria-label={compact ? triggerLabel : undefined}
            title={compact ? triggerLabel : undefined}
            data-has-issues={issues.length > 0 ? 'true' : 'false'}
          />
        )}
      >
        {compact ? (
          <CompactIssuesIndicator
            count={issues.length}
            mobileShell={mobileShell}
            unavailable={checksUnavailable}
          />
        ) : (
          <>
            <IssuesIcon />
            <span className="c-ed-issues-trigger__text">{triggerLabel}</span>
          </>
        )}
      </SideDrawerTrigger>
      <WorkshopSideDrawerContent
        className="c-ed-issues"
        aria-label={translateCopy("authoringissuesdrawer.issueList")}
        closeLabel={translateCopy("authoringissuesdrawer.closeIssueList")}
      >
        <WorkshopOverlayHeader>
          <WorkshopSideDrawerTitle>{translateCopy("authoringissuesdrawer.issueList")}</WorkshopSideDrawerTitle>
          <WorkshopSideDrawerDescription>
            {validationStatus(validation, validationUnavailable, revision, locale)}
          </WorkshopSideDrawerDescription>
          {tallies.length > 0 ? (
            <div className="c-ed-issues__counts">
              {tallies.map(({ severity, count }) => (
                <Badge key={severity} variant={severityBadgeVariant(severity)}>
                  {translateCopy(`issuecounts.${severity}${count === 1 ? 'One' : 'Other'}`, { value1: String(count) })}
                </Badge>
              ))}
            </div>
          ) : null}
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody className="c-ed-issues__body">
          {stale ? (
            <p className="c-workshop-notice" data-tone="warning" role="status">
              {translateCopy("authoringissuesdrawer.contentChangedAfterTheLatestCheckRunChecksAgain")}</p>
          ) : null}
          {validationUnavailable ? (
            <p className="c-workshop-notice" data-tone="warning" role="status">
              {translateCopy("authoringissuesdrawer.validationResultsCouldNotBeLoaded")}</p>
          ) : null}
          {groups.length === 0 && checksUnavailable ? null : groups.length === 0 ? (
            <div className="c-empty">
              <p className="c-empty__title">{translateCopy("authoringissuesdrawer.noValidationIssues")}</p>
            </div>
          ) : (
            groups.map(({ section, items }) => (
              <section className="c-ed-issues__group" key={section.id}>
                <h3 className="c-section-label c-ed-issues__group-label">{section.label}<span>{items.length}</span></h3>
                <ul className="c-ed-issues__list">
                  {items.map((issue) => (
                    <IssueRow draftId={draftId} issue={issue} key={issue.id} onNavigate={() => { setOpen(false); }} />
                  ))}
                </ul>
              </section>
            ))
          )}
          {loadError ? (
            <div className="c-workshop-notice c-ed-issues__error" data-tone="warning" role="alert">
              <span>{loadError}</span>
              {loadErrorDetails ? <FailureDetails {...loadErrorDetails} /> : null}
              <Button disabled={loadingMore} onClick={retryFindings} size="sm" type="button" variant="link">
                {translateCopy("commonrelationshortcut.retry")}
              </Button>
            </div>
          ) : nextOffset !== null ? (
            <LoadMoreFindingsButton
              displayed={findings.length}
              total={totalFindings}
              pending={loadingMore}
              onLoad={() => void loadMoreFindings()}
            />
          ) : null}
        </WorkshopOverlayBody>
      </WorkshopSideDrawerContent>
    </SideDrawer>
  );
}
