'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  worldbookEntitySchemaV1,
  type RegexEntryV1,
  type ScriptEntryV1,
  type WorldbookEntityV1,
} from '@daoyuan/domain/mod-content';
import { ScriptEntryDetails } from '@daoyuan/registry/ui/ScriptEntryDetails';
import type {
  ReviewSubmissionEntryRawTransportV2,
} from '@daoyuan/review/domain';

import { formatStructuredValue } from './format';
import { Badge } from '@daoyuan/ui/badge';

export interface EntryViewProps {
  submissionId: string;
  entry: ReviewSubmissionEntryRawTransportV2;
}

function getEntrytypelabels(locale: Locale = DEFAULT_LOCALE) {
  return {
  worldbook: translate(messages, locale, "regexplacementlabels.worldbook"),
  character: translate(messages, locale, "entrytypelabels.character"),
  regex: translate(messages, locale, "entrytypelabels.regexScript"),
  script: translate(messages, locale, "entrytypelabels.tavernHelperScript"),
} as const;
}

const entryTypeLabels = getEntrytypelabels();

export { entryTypeLabels as reviewEntryTypeLabels };





type ParsedEntryContent =
  | Readonly<{ kind: 'worldbook' | 'character'; entity: WorldbookEntityV1 }>
  | Readonly<{ kind: 'regex'; regex: RegexEntryV1 }>
  | Readonly<{ kind: 'script'; script: ScriptEntryV1 }>
  | null;

function parseEntryContent(
  entry: ReviewSubmissionEntryRawTransportV2,
): ParsedEntryContent {
  if (entry.type === 'regex') {
    const result = regexEntrySchemaV1.safeParse(entry.content);
    return result.success ? { kind: 'regex', regex: result.data } : null;
  }
  if (entry.type === 'script') {
    const result = scriptEntrySchemaV1.safeParse(entry.content);
    return result.success ? { kind: 'script', script: result.data } : null;
  }
  const result = worldbookEntitySchemaV1.safeParse(entry.content);
  return result.success ? { kind: entry.type, entity: result.data } : null;
}

function formatDepthRange(
  minDepth: RegexEntryV1['minDepth'],
  maxDepth: RegexEntryV1['maxDepth'], locale: Locale = DEFAULT_LOCALE,
): string {
  const min = minDepth === null || minDepth < 0 ? translate(messages, locale, "formatdepthrange.unlimited") : String(minDepth);
  const max = maxDepth === null ? translate(messages, locale, "formatdepthrange.unlimited") : String(maxDepth);
  return `${min} ~ ${max}`;
}

function KeywordRow({
  label,
  keywords,
}: Readonly<{ label: string; keywords: readonly string[] }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-facts__row">
      <dt>{label}</dt>
      <dd>
        {keywords.length === 0 ? translateCopy("relationspanel.none") : (
          <span className="c-review-entry-keys">
            {keywords.map((keyword) => (
              <span className="c-review-chip" key={keyword}>{keyword}</span>
            ))}
          </span>
        )}
      </dd>
    </div>
  );
}

function WorldbookEntryContent({
  entity,
  submissionId,
}: Readonly<{
  entity: WorldbookEntityV1;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const worldbookPositionLabels = [
  translateCopy("worldbookpositionlabels.beforeCharacterDefinition"),
  translateCopy("worldbookpositionlabels.afterCharacterDefinition"),
  translateCopy("worldbookpositionlabels.beforeAuthorSNote"),
  translateCopy("worldbookpositionlabels.afterAuthorSNote"),
  translateCopy("worldbookpositionlabels.atSpecifiedDepth"),
  translateCopy("worldbookpositionlabels.beforeExampleMessages"),
  translateCopy("worldbookpositionlabels.afterExampleMessages"),
  translateCopy("worldbookpositionlabels.atSpecifiedOutlet"),
] as const;
  const { worldbook } = entity;
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{entity.displayName}</h3>
        <div className="c-review-section__badges">
          <Badge variant={worldbook.enabled ? 'secondary' : 'destructive'}>
            {worldbook.enabled ? translateCopy("worldbookentrycontent.enable") : translateCopy("worldbookentrycontent.disable")}
          </Badge>
          {worldbook.constant ? <Badge variant="outline">{translateCopy("worldbookentrycontent.alwaysActive")}</Badge> : null}
          {worldbook.selective ? <Badge variant="outline">{translateCopy("worldbookentrycontent.selective")}</Badge> : null}
          <Badge variant="outline">{translateCopy("worldbookentrycontent.regex")}</Badge>
          {worldbook.extensions.exclude_recursion && worldbook.extensions.prevent_recursion ? (
            <Badge variant="outline">{translateCopy("worldbookentrycontent.recursionDisabled")}</Badge>
          ) : (
            <Badge variant="destructive">{translateCopy("worldbookentrycontent.enableRecursiveActivation")}</Badge>
          )}
        </div>
      </div>

      <dl className="c-facts">
        <KeywordRow keywords={worldbook.keys} label={translateCopy("worldbookentrycontent.primaryKeywords")} />
        <KeywordRow keywords={worldbook.secondary_keys} label={translateCopy("worldbookentrycontent.secondaryKeywords")} />
        {worldbook.comment === '' ? null : (
          <div className="c-facts__row">
            <dt>{translateCopy("worldbookentrycontent.note")}</dt>
            <dd>{worldbook.comment}</dd>
          </div>
        )}
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.insertionPosition")}</dt>
          <dd>{worldbookPositionLabels[worldbook.extensions.position]}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.insertionOrder")}</dt>
          <dd>{worldbook.insertion_order}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.excludeRecursiveScan")}</dt>
          <dd>{worldbook.extensions.exclude_recursion ? translateCopy("worldbookentrycontent.on") : translateCopy("worldbookentrycontent.off")}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.preventRecursiveTriggering")}</dt>
          <dd>{worldbook.extensions.prevent_recursion ? translateCopy("worldbookentrycontent.on") : translateCopy("worldbookentrycontent.off")}</dd>
        </div>
        {worldbook.extensions.useProbability ? (
          <div className="c-facts__row">
            <dt>{translateCopy("worldbookentrycontent.activationProbability")}</dt>
            <dd>{worldbook.extensions.probability}%</dd>
          </div>
        ) : null}
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("worldbookentrycontent.content")}</h3>
        </div>
        <pre className="c-review-source"><code>{worldbook.content}</code></pre>
      </div>

      {entity.images.length === 0 ? null : (
        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>{translateCopy("worldbookentrycontent.image")}</h3>
            <Badge variant="outline">{entity.images.length} {translateCopy("worldbookentrycontent.images")}</Badge>
          </div>
          <ul className="c-review-list">
            {entity.images.map((image) => (
              <li className="c-review-list__row" key={image.assetId}>
                <a
                  className="c-review-asset-link"
                  href={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
                  rel="noopener"
                  target="_blank"
                >
                  {/* Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                  <img
                    alt={image.theme}
                    className="c-review-asset__thumb"
                    loading="lazy"
                    src={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
                  />
                  <span>{image.theme}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function RegexEntryContent({
  regex,
}: Readonly<{ regex: RegexEntryV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const regexPlacementLabels: Readonly<
  Record<RegexEntryV1['placement'][number], string>
> = {
  1: translateCopy("regexplacementlabels.userInput"),
  2: translateCopy("regexplacementlabels.aiOutput"),
  3: translateCopy("regexplacementlabels.quickCommand"),
  5: translateCopy("regexplacementlabels.worldbook"),
  6: translateCopy("regexplacementlabels.reasoningContent"),
};
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{regex.scriptName}</h3>
        <div className="c-review-section__badges">
          {regex.disabled
            ? <Badge variant="destructive">{translateCopy("worldbookentrycontent.disable")}</Badge>
            : <Badge variant="secondary">{translateCopy("worldbookentrycontent.enable")}</Badge>}
          {regex.runOnEdit ? <Badge variant="outline">{translateCopy("regexentrycontent.runWhileEditing")}</Badge> : null}
          {regex.markdownOnly ? <Badge variant="outline">{translateCopy("regexentrycontent.markdownOnly")}</Badge> : null}
          {regex.promptOnly ? <Badge variant="outline">{translateCopy("regexentrycontent.promptOnly")}</Badge> : null}
        </div>
      </div>

      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("regexentrycontent.appliesTo")}</dt>
          <dd>
            {regex.placement.map((placement) => regexPlacementLabels[placement])
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexentrycontent.depthRange")}</dt>
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth, locale)}</dd>
        </div>
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("regexentrycontent.findRegex")}</h3>
        </div>
        <pre className="c-review-source"><code>{regex.findRegex}</code></pre>
      </div>
      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("regexentrycontent.replaceWith")}</h3>
        </div>
        <pre className="c-review-source"><code>{regex.replaceString}</code></pre>
      </div>
    </>
  );
}

function ScriptEntryContent({
  entryId,
  script,
}: Readonly<{ entryId: string; script: ScriptEntryV1 }>) {
  const translateCopy = useTranslations(messages);
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{script.name}</h3>
        <div className="c-review-section__badges">
          {script.enabled
            ? <Badge variant="secondary">{translateCopy("worldbookentrycontent.enable")}</Badge>
            : <Badge variant="destructive">{translateCopy("worldbookentrycontent.disable")}</Badge>}
        </div>
      </div>
      <ScriptEntryDetails fragmentIdPrefix={`review-entry-${entryId}-`} script={script} />
    </>
  );
}

/**
 * Read-only structured preview of a submitted entry. Author text is only ever
 * rendered as escaped React text (script info as sanitized Markdown without
 * images); script code is never executed. Content that does not match the
 * known schema falls back to a visible raw JSON view instead of a blank card.
 */
export function EntryView({ entry, submissionId }: EntryViewProps) {
  const translateCopy = useTranslations(messages);
  const parsed = parseEntryContent(entry);
  return (
    <>
      {parsed === null ? (
        <>
          <p className="c-workshop-notice" data-tone="warning">
            {translateCopy("reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing")}</p>
          <pre className="c-review-source">
            <code>{formatStructuredValue(entry.content)}</code>
          </pre>
        </>
      ) : (
        <>
          {parsed.kind === 'regex' ? <RegexEntryContent regex={parsed.regex} /> : null}
          {parsed.kind === 'script'
            ? <ScriptEntryContent entryId={entry.entryId} script={parsed.script} />
            : null}
          {parsed.kind === 'worldbook' || parsed.kind === 'character' ? (
            <WorldbookEntryContent
              entity={parsed.entity}
              submissionId={submissionId}
            />
          ) : null}
          <details className="c-review-details">
            <summary>{translateCopy("reviewentryview.rawJson")}</summary>
            <div className="c-review-details__body">
              <pre className="c-review-source">
                <code>{formatStructuredValue(entry.content)}</code>
              </pre>
            </div>
          </details>
        </>
      )}
      <div>
        <a
          href={`/workshop/api/review/submissions/${submissionId}/entries/${entry.entryId}`}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("reviewentryview.openCompleteEntryJson")}</a>
      </div>
    </>
  );
}
