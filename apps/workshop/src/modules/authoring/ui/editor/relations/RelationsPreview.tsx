'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/messages';


import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';

import type { WorkshopDraftResolutionPreviewAttemptV1 } from '@/modules/authoring/domain';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { WorkshopDataError } from '@/modules/client-data';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useDraftResolutionPreviewProjection } from '../data/relations-data';

type ResolvedAttempt = Extract<WorkshopDraftResolutionPreviewAttemptV1, { status: 'resolved' }>;

export function DependencyPathList({
  path,
}: Readonly<{
  path: readonly Readonly<{ declaredById: string; targetId: string; range: string }>[];
}>) {
  return (
    <ol className="c-relations-path">
      {path.map(({ declaredById, targetId, range }) => (
        <li key={`${declaredById}:${targetId}:${range}`}>
          <code>{declaredById}</code>
          <span aria-hidden="true">→</span>
          <code>{targetId}</code>
          <span className="c-relations-path__range">{range}</span>
        </li>
      ))}
    </ol>
  );
}



function ResolvedAttemptDetails({ attempt }: { attempt: ResolvedAttempt }) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-relations-attempt__details">
      <details>
        <summary>
          {translateCopy("resolvedattemptdetails.dependencyCheckDetails")}{attempt.loadOrder.length} {translateCopy("resolvedattemptdetails.items")}{attempt.dependencyDeclarations.length} {translateCopy("resolvedattemptdetails.dependencies")}</summary>
        <strong>{translateCopy("resolvedattemptdetails.daoyuanCoreDependencyPath")}</strong>
        <DependencyPathList path={attempt.dependencyPath} />
        <div className="c-relations-graph">
          <div>
            <strong>{translateCopy("resolvedattemptdetails.executionOrder")}</strong>
            <ol>
              {attempt.loadOrder.map(({ id, kind }) => (
                <li key={`${kind}:${id}`}>
                  <code>{id}</code>
                  <span>{kind === 'component' ? translateCopy("resolvedattemptdetails.systemComponent") : translateCopy("resolvedattemptdetails.work")}</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <strong>{translateCopy("resolvedattemptdetails.activeDependencies")}</strong>
            <ul>
              {attempt.dependencyDeclarations.map(({ declaredById, targetId, range }) => (
                <li key={`${declaredById}:${targetId}:${range}`}>
                  <code>{declaredById} → {targetId}</code>
                  <span>{range}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}

export function RelationsPreview({
  draftId,
  revision,
}: Readonly<{
  draftId: string;
  revision: number | null;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const ISSUE_COPY: Readonly<Record<string, string>> = {
  CORE_VERSION_UNSUPPORTED: translateCopy("issueCopy.coreVersionUnsupported"),
  REQUESTED_PACKAGE_UNAVAILABLE: translateCopy("issueCopy.targetWorkUnavailable"),
  PINNED_RELEASE_UNAVAILABLE: translateCopy("issueCopy.pinnedVersionUnavailable"),
  RETAINED_RELEASE_UNAVAILABLE: translateCopy("issueCopy.installedVersionCannotBeRetained"),
  PACKAGE_EXCLUDED: translateCopy("issueCopy.dependencyTargetExcluded"),
  REPLACEABLE_COMPONENT_GROUP_INVALID: translateCopy("issueCopy.invalidReplacementComponentGroup"),
  DEPENDENCY_TARGET_UNAVAILABLE: translateCopy("issueCopy.dependencyTargetMissing"),
  DEPENDENCY_RANGE_UNSATISFIED: translateCopy("issueCopy.noVersionSatisfiesTheDependencyRange"),
  NO_COMPATIBLE_RELEASE: translateCopy("issueCopy.noCompatiblePublishedVersion"),
  NODE_CONFLICT: translateCopy("issueCopy.dependencyGraphConflict"),
  DEPENDENCY_CYCLE: translateCopy("issueCopy.dependencyGraphCycle"),
  CORE_UNREACHABLE: translateCopy("issueCopy.noDependencyPathToDaoyuanCore"),
};
  const previewState = useDraftResolutionPreviewProjection(draftId, revision);
  const projectionSafe = revision !== null;
  const checking = previewState.isLoading || previewState.isValidating;
  const preview = projectionSafe && !previewState.error
    && previewState.data?.revision === revision
    ? previewState.data
    : undefined;
  const status = !projectionSafe ? translateCopy("relationspreview.waitingToSave")
    : checking ? translateCopy("relationspreview.checking")
      : previewState.error ? translateCopy("relationspreview.checksUnavailable")
        : preview ? preview.resolvable ? translateCopy("relationspreview.checksPassed") : translateCopy("relationspreview.issuesFound") : translateCopy("relationspreview.waitingForChecks");
  const previewMessage = !projectionSafe ? translateCopy("relationspreview.checkResultsUpdateAutomaticallyAfterChangesAreSaved")
    : checking ? translateCopy("relationspreview.loadingPublishedContentAndCheckingDependencyAndVersionCompatibility")
      : previewState.error instanceof WorkshopDataError && previewState.error.status === 422
      ? translateCopy("relationspreview.theDraftStillHasIncompleteFieldsChecksWillRun")
      : previewState.error
        ? presentWorkshopAuthoringFailure(previewState.error, translateCopy("relationspreview.dependenciesCouldNotBeCheckedTryAgainLater"), locale)
        : null;

  return (
    <section aria-labelledby="relations-preview-title" className="c-panel c-relations-preview">
      <div className="c-panel__head">
        <h3 className="c-panel__title" id="relations-preview-title">{translateCopy("relationspreview.dependencyChecks")}</h3>
        <Badge variant={preview?.resolvable ? 'default' : 'outline'} aria-busy={checking}>
          {checking ? <LoadingIcon data-icon="inline-start" /> : null}
          {status}
        </Badge>
      </div>
      <div className="c-panel__body c-relations-preview__body">
        {previewMessage && !preview ? (
          <p className="c-relations-preview__summary" role="status">{previewMessage}</p>
        ) : null}
        {projectionSafe && previewState.error ? (
          <Button disabled={checking} onClick={() => { void previewState.mutate().catch(() => undefined); }} size="sm" type="button" variant="outline">
            {translateCopy("relationspreview.retryChecks")}</Button>
        ) : null}
        {preview ? (
          <>
            <p className="c-relations-preview__cores">
              {translateCopy("relationspreview.compatibleDaoyuanCoreVersions")}<code>{preview.compatibleCoreVersions.length > 0
                ? preview.compatibleCoreVersions.join('、')
                : translateCopy("relationspreview.none")}</code>
            </p>
            <ol className="c-relations-attempts">
              {preview.attempts.map((attempt) => (
                <li className="c-relations-attempt" data-status={attempt.status} key={attempt.coreVersion}>
                  <div className="c-relations-attempt__head">
                    <strong>{translateCopy("relationspreview.daoyuanCore")}{attempt.coreVersion}</strong>
                    <Badge variant={attempt.status === 'resolved' ? 'default' : 'destructive'}>
                      {attempt.status === 'resolved' ? translateCopy("relationspreview.verified") : translateCopy("relationspreview.issues", { value1: String(attempt.issues.length) })}
                    </Badge>
                  </div>
                  {attempt.status === 'failed' ? (
                    <ul className="c-relations-attempt__issues">
                      {attempt.issues.map((issue, issueIndex) => (
                        <li key={`${issue.code}:${issueIndex}`}>
                          <strong>{ISSUE_COPY[issue.code] ?? issue.code}</strong>
                          <span>{issue.message}</span>
                          {issue.dependencyPath.length > 0 ? (
                            <code>
                              {issue.dependencyPath.map(({ declaredById, targetId, range }) => (
                                `${declaredById} → ${targetId} ${range}`
                              )).join(' · ')}
                            </code>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : <ResolvedAttemptDetails attempt={attempt} />}
                </li>
              ))}
            </ol>
          </>
        ) : null}
      </div>
    </section>
  );
}
