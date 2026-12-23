'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import semver from 'semver';

import type { WorkshopDraftResolutionPreviewAttemptV1 } from '@daoyuan/editor/authoring/domain';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useOptionalDraftEditor } from '../../state';
import { useDraftResolutionPreviewProjection } from '../data/relations-data';
import { useRelationTargetName } from './CommonRelationShortcuts';
import { presentResolutionIssue } from './resolution-issue-presentation';
import { retryRead } from '../data/retry-read';

type ResolvedAttempt = Extract<WorkshopDraftResolutionPreviewAttemptV1, { status: 'resolved' }>;
type FailedAttempt = Extract<WorkshopDraftResolutionPreviewAttemptV1, { status: 'failed' }>;

function newestFirst(left: string, right: string): number {
  return semver.rcompare(left, right);
}

/** The compatible Core versions as one span: the oldest to the newest. */
function coreSpan(versions: readonly string[]): string | null {
  if (versions.length === 0) return null;
  const sorted = [...versions].sort(newestFirst);
  const newest = sorted[0]!;
  const oldest = sorted[sorted.length - 1]!;
  return newest === oldest ? newest : `${oldest} – ${newest}`;
}

function LoadOrderItem({
  index,
  name,
  self,
  tip,
  version,
}: Readonly<{ index: number; name: string; self: boolean; tip: string; version: string }>) {
  return (
    <li className={self ? 'c-relations-order__item is-self' : 'c-relations-order__item'}>
      <span className="c-relations-order__n">{index + 1}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <b tabIndex={0}>{name}</b>
        </TooltipTrigger>
        <TooltipContent side="left">{tip}</TooltipContent>
      </Tooltip>
      <small>{version}</small>
    </li>
  );
}

/** A load-order row for another package or Core, named as the directory knows it. */
function TargetLoadOrderItem({ id, index, version }: Readonly<{ id: string; index: number; version: string }>) {
  const name = useRelationTargetName(id);
  return <LoadOrderItem index={index} name={name} self={false} tip={`${name} · ${id}`} version={version} />;
}

function LoadOrder({
  attempt,
  packageId,
  selfVersion,
}: Readonly<{ attempt: ResolvedAttempt; packageId: string; selfVersion: string }>) {
  const translateCopy = useTranslations(messages);
  const workName = useOptionalDraftEditor()?.draft.displayName ?? translateCopy('checks.thisWork');
  const versionOf = (id: string, kind: 'core' | 'package') => {
    if (id === packageId) return selfVersion;
    if (kind === 'core') return attempt.coreVersion;
    return attempt.dependencyDeclarations.find((declaration) => (
      declaration.declaredById === packageId && declaration.targetId === id
    ))?.range ?? attempt.dependencyDeclarations.find((declaration) => declaration.targetId === id)?.range ?? '';
  };
  return (
    <div className="c-relations-field">
      <span className="c-relations-label">{translateCopy('checks.loadOrder')}</span>
      <ol className="c-relations-order">
        {attempt.loadOrder.map(({ id, kind }, index) => (id === packageId
          ? <LoadOrderItem index={index} key={`${kind}:${id}`} name={workName} self tip={workName} version={versionOf(id, kind)} />
          : <TargetLoadOrderItem id={id} index={index} key={`${kind}:${id}`} version={versionOf(id, kind)} />
        ))}
      </ol>
    </div>
  );
}

function AttemptIssues({ attempts }: Readonly<{ attempts: readonly FailedAttempt[] }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  return (
    <ul className="c-relations-issues">
      {attempts.map((attempt) => (
        <li key={attempt.coreVersion}>
          <span className="c-relations-label">{translateCopy('checks.coreIssues', { version: attempt.coreVersion })}</span>
          <ul>
            {attempt.issues.map((issue, issueIndex) => (
              <li key={`${issue.code}:${issueIndex}`}>
                {presentResolutionIssue(issue, locale)}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** The aside of the page: whether the saved declarations resolve, against which Core, in what order. */
export function RelationsPreview({
  draftId,
  packageId,
  revision,
}: Readonly<{
  draftId: string;
  packageId: string;
  revision: number | null;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const previewState = useDraftResolutionPreviewProjection(draftId, revision);
  const projectionSafe = revision !== null;
  const checking = previewState.isLoading || previewState.isValidating;
  const preview = projectionSafe && !previewState.error
    && previewState.data?.revision === revision
    ? previewState.data
    : undefined;
  const status = !projectionSafe ? translateCopy('checks.waitingToSave')
    : checking ? translateCopy('checks.checking')
      : previewState.error ? translateCopy('checks.unavailable')
        : preview ? preview.resolvable ? translateCopy('checks.passed') : translateCopy('checks.issuesFound') : translateCopy('checks.waiting');
  const variant = checking || !preview ? 'outline' : preview.resolvable ? 'success' : 'destructive';
  // The server answers 422 for a Draft that is not complete enough to resolve: an answer, not an outage.
  const incomplete = previewState.error instanceof WorkshopDataError && previewState.error.status === 422;
  const previewMessage = !projectionSafe ? translateCopy('checks.resultsAfterSave')
    : checking ? null
      : incomplete
        ? translateCopy('checks.incompleteDraft')
        : previewState.error
          ? presentWorkshopAuthoringFailure(previewState.error, translateCopy('checks.failed'), locale)
          : null;
  const resolved = preview?.attempts
    .filter((attempt): attempt is ResolvedAttempt => attempt.status === 'resolved')
    .sort((left, right) => newestFirst(left.coreVersion, right.coreVersion))[0];
  const failed = preview && !preview.resolvable
    ? preview.attempts.filter((attempt): attempt is FailedAttempt => attempt.status === 'failed')
    : [];
  const compatibleCore = preview ? coreSpan(preview.compatibleCoreVersions) ?? translateCopy('checks.none') : null;
  const selfVersion = preview?.version.status === 'valid' ? preview.version.value : '';

  return (
    <section aria-labelledby="relations-preview-title" className="c-panel c-relations-card">
      <div className="c-relations-card__head">
        <h3 id="relations-preview-title">{translateCopy('checks.title')}</h3>
      </div>
      <div className="c-relations-check-status">
        <Badge variant={variant} aria-busy={checking}>
          {checking ? <LoadingIcon data-icon="inline-start" /> : null}
          {status}
        </Badge>
        <small>{translateCopy('checks.runsAfterSave')}</small>
      </div>
      {previewMessage && !preview ? (
        <p className="c-relations-hint" role="status">{previewMessage}</p>
      ) : null}
      {projectionSafe && previewState.error && !incomplete && !checking ? (
        <AuthoringFailureReport error={previewState.error} operation="get_resolution_preview" />
      ) : null}
      {projectionSafe && previewState.error ? (
        <Button
          className="c-relations-check-retry"
          disabled={checking}
          onClick={() => { retryRead(() => previewState.mutate()); }}
          size="sm"
          type="button"
          variant="outline"
        >
          {translateCopy('checks.retry')}
        </Button>
      ) : null}
      {compatibleCore !== null ? (
        <dl className="c-relations-kv">
          <dt>{translateCopy('checks.compatibleCore')}</dt>
          <dd title={preview?.compatibleCoreVersions.join(', ')}>{compatibleCore}</dd>
        </dl>
      ) : null}
      {resolved ? <LoadOrder attempt={resolved} packageId={packageId} selfVersion={selfVersion} /> : null}
      {failed.length > 0 ? <AttemptIssues attempts={failed} /> : null}
    </section>
  );
}
