'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { WORKSHOP_TEXT_POINTER, type WorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { Badge } from '@daoyuan/ui/badge';
import { LineDiff } from '@daoyuan/ui/line-diff';

import type {
  ReviewReplacementEffectTransport,
  ReviewReplacementEntryRawTransport,
  ReviewReplacementFailureTransport,
} from '@daoyuan/review/domain';

import { reviewEntryKind } from '../kinds';
import { reviewEffectiveChanges, type ReviewEffectiveChange } from './effective-changes';
import { formatStructuredValue } from './format';
import { reviewLineDiff, reviewTextPatchDiff } from './text-patch-diff';

/** Text reads as itself; every other value as JSON. */
function formatEffectiveValue(value: unknown): string {
  return typeof value === 'string' ? value : formatStructuredValue(value);
}

const CHANGE_BADGE_VARIANT = {
  added: 'success',
  removed: 'destructive',
  changed: 'outline',
} as const satisfies Record<ReviewEffectiveChange['kind'], string>;

/** The body a text patch edits reads as a line diff; every other value as itself, before and after. */
function EffectiveValues({ change }: Readonly<{ change: ReviewEffectiveChange }>) {
  const translateCopy = useTranslations(messages);
  if (change.kind === 'changed' && change.pointer === WORKSHOP_TEXT_POINTER
    && typeof change.before === 'string' && typeof change.after === 'string') {
    return <LineDiff rows={reviewLineDiff(change.before, change.after).rows} />;
  }
  return (
    <>
      {'before' in change ? (
        <pre aria-label={translateCopy('replacemententry.original')} className="c-review-source">
          <code>{formatEffectiveValue(change.before)}</code>
        </pre>
      ) : null}
      {'after' in change ? (
        <pre aria-label={translateCopy('replacemententry.patched')} className="c-review-source">
          <code>{formatEffectiveValue(change.after)}</code>
        </pre>
      ) : null}
    </>
  );
}

function EffectiveChanges({ effect }: Readonly<{ effect: Extract<ReviewReplacementEffectTransport, { status: 'patched' }> }>) {
  const translateCopy = useTranslations(messages);
  const changes = reviewEffectiveChanges(effect.original, effect.result);
  const changeLabels: Readonly<Record<ReviewEffectiveChange['kind'], string>> = {
    added: translateCopy('replacemententry.added'),
    removed: translateCopy('replacemententry.removed'),
    changed: translateCopy('replacemententry.changed'),
  };
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy('replacemententry.effectiveChanges')}</h3>
        <Badge variant="outline">
          {changes.length === 1
            ? translateCopy('replacemententry.fieldCountOne')
            : translateCopy('replacemententry.fieldCount', { value1: String(changes.length) })}
        </Badge>
      </div>
      {changes.length === 0 ? (
        <p className="c-empty-note">{translateCopy('replacemententry.noEffectiveChanges')}</p>
      ) : (
        <ol className="c-review-list">
          {changes.map((change) => (
            <li className="c-review-list__row" key={change.pointer}>
              <Badge variant={CHANGE_BADGE_VARIANT[change.kind]}>{changeLabels[change.kind]}</Badge>
              <code className="c-mono">{change.pointer || '/'}</code>
              <EffectiveValues change={change} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function PatchedEntry({
  entry,
  result,
  submissionId,
}: Readonly<{
  entry: ReviewReplacementEntryRawTransport;
  result: unknown;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const detail = reviewEntryKind(entry.type).detail(
    { entryId: entry.entryId, type: entry.type, content: result },
    submissionId,
  );
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy('replacemententry.patchedEntry')}</h3>
      </div>
      {detail ?? (
        <>
          <p className="c-workshop-notice" data-tone="warning">
            {translateCopy('reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing')}
          </p>
          <pre className="c-review-source">
            <code>{formatStructuredValue(result)}</code>
          </pre>
        </>
      )}
    </div>
  );
}

function PatchFailure({ failure }: Readonly<{ failure: ReviewReplacementFailureTransport }>) {
  const translateCopy = useTranslations(messages);
  const summary = (() => {
    switch (failure.reason) {
      case 'operation-failed':
        return translateCopy('replacemententry.operationFailed', { value1: String(failure.operationIndex + 1) });
      case 'text-base-mismatch':
        return translateCopy('replacemententry.textBaseMismatch', { version: failure.baseVersion });
      case 'text-patch-invalid':
        return translateCopy('replacemententry.textPatchInvalid', { version: failure.baseVersion });
      case 'text-body-changed':
        return translateCopy('replacemententry.textBodyChanged');
      case 'identity-changed':
        return translateCopy('replacemententry.identityChanged');
      case 'content-invalid':
        return translateCopy('replacemententry.contentInvalid');
    }
  })();
  const issues = 'issues' in failure
    ? failure.issues
    : [{ pointer: failure.pointer, message: 'message' in failure ? failure.message : null }];
  return (
    <div className="c-workshop-notice" data-tone="error" role="alert">
      <p>{translateCopy('replacemententry.patchInvalid')}</p>
      <p>{summary}</p>
      <ul className="c-review-list">
        {issues.map(({ pointer, message }, index) => (
          <li className="c-review-list__row" key={`${index}:${pointer}`}>
            <code className="c-mono">{pointer || '/'}</code>
            <span>{message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A body hash's leading and trailing digits: enough to compare by eye. */
function shortHash(hash: string): string {
  const digits = hash.replace(/^sha256:/u, '');
  return digits.length > 20 ? `${digits.slice(0, 12)}…${digits.slice(-8)}` : digits;
}

/**
 * A signed text patch whose result can't be shown: its body edit as a line
 * diff, applied to the original when that is the body it was made against,
 * otherwise as written.
 */
function BodyEdit({
  effect,
  textPatch,
}: Readonly<{
  effect: Exclude<ReviewReplacementEffectTransport, { status: 'patched' }>;
  textPatch: WorkshopTextPatch;
}>) {
  const translateCopy = useTranslations(messages);
  const version = textPatch.baseVersion;
  const mismatch = effect.status === 'patch-invalid' && effect.failure.reason === 'text-base-mismatch';
  const diff = reviewTextPatchDiff(
    textPatch.diff,
    effect.status === 'patch-invalid' && !mismatch ? effect.original : undefined,
  );
  const note = diff.applied
    ? translateCopy('replacemententry.bodyEditApplied', { version })
    : effect.status === 'original-unavailable'
      ? translateCopy('replacemententry.bodyEditUnavailable', { version })
      : mismatch
        ? translateCopy('replacemententry.bodyEditMismatch', { version, ownerVersion: effect.ownerVersion })
        : translateCopy('replacemententry.bodyEditInvalid', { version });
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy('replacemententry.bodyEdit')}</h3>
        <Badge variant="outline">
          {translateCopy('replacemententry.lineCounts', { added: String(diff.added), removed: String(diff.removed) })}
        </Badge>
      </div>
      <p className="c-review-subsection__note">{note}</p>
      <LineDiff rows={diff.rows} />
    </div>
  );
}

/**
 * Read-only review of an in-place replacement: its target, what its ordered
 * patch makes of the target's exact original (the effective changes and the
 * patched entry in its kind's own presentation), or why that cannot be shown.
 * The bare patch is always listed but never stands in for the result.
 */
export function ReplacementEntryView({
  entry,
  submissionId,
}: Readonly<{
  entry: ReviewReplacementEntryRawTransport;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { effect } = entry;
  const textPatch = 'textPatch' in entry ? entry.textPatch : undefined;
  return (
    <>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy('replacemententry.operation')}</dt>
          <dd><Badge variant="outline">{translateCopy('replacemententry.inPlaceReplacement')}</Badge></dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy('replacemententry.targetOwner')}</dt>
          <dd><code className="c-mono">{entry.target.packageId}</code></dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy('replacemententry.targetEntry')}</dt>
          <dd><code className="c-mono">{entry.target.entryId}</code></dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy('replacemententry.originalVersion')}</dt>
          <dd>
            {effect.status === 'original-unavailable'
              ? translateCopy('replacemententry.unavailable')
              : <code className="c-mono">{effect.ownerVersion}</code>}
          </dd>
        </div>
        {textPatch && (effect.status === 'original-unavailable' || effect.ownerVersion !== textPatch.baseVersion) ? (
          <div className="c-facts__row">
            <dt>{translateCopy('replacemententry.editedFrom')}</dt>
            <dd><code className="c-mono">{textPatch.baseVersion}</code></dd>
          </div>
        ) : null}
        {textPatch ? (
          <div className="c-facts__row">
            <dt>{translateCopy('replacemententry.originalBodyHash')}</dt>
            <dd><code className="c-mono">{shortHash(textPatch.baseHash)}</code></dd>
          </div>
        ) : null}
      </dl>

      {effect.status === 'original-unavailable' ? (
        <p className="c-workshop-notice" data-tone="warning" role="status">
          {translateCopy('replacemententry.originalUnavailable')}
        </p>
      ) : null}
      {effect.status === 'patch-invalid' ? <PatchFailure failure={effect.failure} /> : null}
      {effect.status === 'patched' ? (
        <>
          <EffectiveChanges effect={effect} />
          <PatchedEntry entry={entry} result={effect.result} submissionId={submissionId} />
        </>
      ) : null}

      {textPatch && effect.status !== 'patched' ? <BodyEdit effect={effect} textPatch={textPatch} /> : null}
      {textPatch ? (
        <details className="c-disclosure c-disclosure--boxed">
          <summary>{translateCopy('replacemententry.signedTextPatch')}</summary>
          <div className="c-disclosure__body">
            <code>{textPatch.baseHash}</code>
            <pre className="c-review-source"><code>{textPatch.diff}</code></pre>
          </div>
        </details>
      ) : null}
      {entry.patch ? (
        <details className="c-disclosure c-disclosure--boxed" open={effect.status !== 'patched'}>
          <summary>
            {entry.patch.length === 1
              ? translateCopy('replacemententry.patchOne')
              : translateCopy('replacemententry.patch', { value1: String(entry.patch.length) })}
          </summary>
          <div className="c-disclosure__body">
            <pre className="c-review-source">
              <code>{formatStructuredValue(entry.patch)}</code>
            </pre>
          </div>
        </details>
      ) : null}
      {effect.status === 'original-unavailable' ? null : (
        <details className="c-disclosure c-disclosure--boxed">
          <summary>{translateCopy('replacemententry.originalJson')}</summary>
          <div className="c-disclosure__body">
            <pre className="c-review-source">
              <code>{formatStructuredValue(effect.original)}</code>
            </pre>
          </div>
        </details>
      )}
      <div>
        <a
          href={`/workshop/api/review/submissions/${submissionId}/entries/${entry.entryId}`}
          rel="noopener"
          target="_blank"
        >
          {translateCopy('reviewentryview.openCompleteEntryJson')}</a>
      </div>
    </>
  );
}
