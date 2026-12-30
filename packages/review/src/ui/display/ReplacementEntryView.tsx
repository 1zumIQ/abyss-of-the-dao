'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { WORKSHOP_TEXT_POINTER, type WorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { Badge } from '@daoyuan/ui/badge';
import { entryFieldValue } from '@daoyuan/release-presentation/domain/entry-fields';
import { textDiff, textPatchDiff } from '@daoyuan/release-presentation/domain/text-patch-diff';
import { BaseVersionFact, ChangedSource, ChangeList, ChangeRow, TextChangeRow } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryChanges';
import { Fact, FactsPanel, SourceFold } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';

import type {
  ReviewReplacementEffectTransport,
  ReviewReplacementEntryRawTransport,
  ReviewReplacementFailureTransport,
} from '@daoyuan/review/domain';

import { useMemo } from 'react';

import { reviewEntryKind } from '../kinds';
import { reviewEffectiveChanges, type ReviewEffectiveChange } from './effective-changes';
import { formatStructuredValue } from './format';
import { InvalidEntryContent } from './InvalidEntryContent';

const CHANGE_TONE = {
  added: 'added',
  removed: 'removed',
  changed: undefined,
} as const satisfies Record<ReviewEffectiveChange['kind'], string | undefined>;

/** The body a text patch edits, as a line diff. */
function BodyChangeRow({ after, before, pointer }: Readonly<{ after: string; before: string; pointer: string }>) {
  return <TextChangeRow diff={useMemo(() => textDiff(before, after), [after, before])} pointer={pointer} />;
}

/** One field the patch changes, from its original value to the patched one. */
function EffectiveChangeRow({ change }: Readonly<{ change: ReviewEffectiveChange }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  if (change.kind === 'changed' && change.pointer === WORKSHOP_TEXT_POINTER
    && typeof change.before === 'string' && typeof change.after === 'string') {
    return <BodyChangeRow after={change.after} before={change.before} pointer={change.pointer} />;
  }
  const before = 'before' in change ? entryFieldValue(change.pointer, change.before, locale) : null;
  const after = 'after' in change ? entryFieldValue(change.pointer, change.after, locale) : null;
  const sides = [before, after].flatMap((side) => side ?? []);
  // A side too long to read inline takes the other one with it, so each stands under its own name.
  const inline = sides.every(({ phrase }) => phrase !== null);
  return (
    <ChangeRow
      pointer={change.pointer}
      value={(
        <>
          <span data-tone={CHANGE_TONE[change.kind]}>{translateCopy(`replacemententry.${change.kind}`)}</span>
          {inline ? ` ${sides.map(({ phrase }) => phrase).join(' → ')}` : null}
        </>
      )}
    >
      {before && !inline ? <ChangedSource name={translateCopy('replacemententry.original')} value={before} /> : null}
      {after && !inline ? <ChangedSource name={translateCopy('replacemententry.patched')} value={after} /> : null}
    </ChangeRow>
  );
}

function EffectiveChanges({ effect }: Readonly<{ effect: Extract<ReviewReplacementEffectTransport, { status: 'patched' }> }>) {
  const translateCopy = useTranslations(messages);
  const changes = useMemo(() => reviewEffectiveChanges(effect.original, effect.result), [effect]);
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
        <ChangeList>{changes.map((change) => <EffectiveChangeRow change={change} key={change.pointer} />)}</ChangeList>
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
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy('replacemententry.patchedEntry')}</h3>
      </div>
      {reviewEntryKind(entry.type).patched(result, entry.entryId, submissionId) ?? <InvalidEntryContent content={result} />}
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
  const diff = useMemo(
    () => textPatchDiff(textPatch, effect.status === 'patch-invalid' ? effect : undefined),
    [effect, textPatch],
  );
  const note = diff.status === 'applied'
    ? translateCopy('replacemententry.bodyEditApplied', { version })
    : effect.status === 'original-unavailable'
      ? translateCopy('replacemententry.bodyEditUnavailable', { version })
      : diff.status === 'text-base-mismatch'
        ? translateCopy('replacemententry.bodyEditMismatch', { version, ownerVersion: effect.ownerVersion })
        : translateCopy('replacemententry.bodyEditInvalid', { version });
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy('replacemententry.bodyEdit')}</h3>
      </div>
      <p className="c-review-subsection__note">{note}</p>
      <ChangeList><TextChangeRow diff={diff} pointer={WORKSHOP_TEXT_POINTER} /></ChangeList>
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
      <FactsPanel columns={3}>
        <Fact label={translateCopy('replacemententry.targetOwner')}>{entry.target.packageId}</Fact>
        <Fact label={translateCopy('replacemententry.targetEntry')} span={2}>{entry.target.entryId}</Fact>
        <Fact label={translateCopy('replacemententry.originalVersion')}>
          {effect.status === 'original-unavailable' ? translateCopy('replacemententry.unavailable') : effect.ownerVersion}
        </Fact>
        {textPatch && (effect.status === 'original-unavailable' || effect.ownerVersion !== textPatch.baseVersion) ? (
          <BaseVersionFact textPatch={textPatch} />
        ) : null}
        {textPatch ? (
          <Fact label={translateCopy('replacemententry.originalBodyHash')}>{shortHash(textPatch.baseHash)}</Fact>
        ) : null}
      </FactsPanel>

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
        <SourceFold
          name={translateCopy('replacemententry.signedTextPatch')}
          format="Diff"
          source={`${textPatch.baseHash}\n${textPatch.diff}`}
        />
      ) : null}
      {entry.patch ? (
        <SourceFold
          name={entry.patch.length === 1
            ? translateCopy('replacemententry.patchOne')
            : translateCopy('replacemententry.patch', { value1: String(entry.patch.length) })}
          source={formatStructuredValue(entry.patch)}
          format="JSON"
          open={effect.status !== 'patched'}
        />
      ) : null}
      {effect.status === 'original-unavailable' ? null : (
        <SourceFold
          name={translateCopy('replacemententry.originalJson')}
          source={formatStructuredValue(effect.original)}
          format="JSON"
        />
      )}
    </>
  );
}
