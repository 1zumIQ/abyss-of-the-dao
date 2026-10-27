'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useMemo } from 'react';

import {
  type WorkshopModalAssetDataV4,
} from '@daoyuan/domain/modal-asset';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import {
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  type ScriptEntryV1,
} from '@daoyuan/domain/mod-content';
import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import {
  entryKindLabelsForLocale,
  formatBytes,
  regexPlacementLabelsForLocale,
  worldbookPositionLabelsForLocale,
} from '@daoyuan/registry/domain/presentation';
import { openingModeLabel } from '@daoyuan/registry/domain/opening-preset-fields';
import { OpeningPresetDetails } from '@daoyuan/registry/ui/OpeningPresetValues';
import { ScriptEntryDetails } from '@daoyuan/registry/ui/ScriptEntryDetails';
import { Badge } from '@daoyuan/ui/badge';

import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';
import { WorkshopEntryModalContent } from '../WorkshopEntryModalContent';

type MessageTranslator = (key: keyof typeof registryMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(registryMessages, DEFAULT_LOCALE, key, params);

type WorkshopEntryDocument = WorkshopModalAssetDataV4['document'];
type RegexEntry = ReturnType<typeof regexEntrySchemaV1.parse>;
type ConsumerReleaseEntrySourcePageV1 = Extract<
  ConsumerReleaseEntryDetailPageV1,
  Readonly<{ presentation: 'source' }>
>;

/** Complete single-page source JSON, or undefined when the source is paginated or malformed. */
function parseCompleteSource(detail: ConsumerReleaseEntrySourcePageV1): unknown {
  if (detail.page.offset !== 0 || detail.page.nextOffset !== null) return undefined;
  try {
    return JSON.parse(detail.page.source);
  } catch {
    return undefined;
  }
}

/**
 * Parse structured entry details only when the first page contains complete JSON. Pagination or parsing failures
 * fall back to the source view.
 */
function parseRegexDetail(
  detail: ConsumerReleaseEntrySourcePageV1,
): RegexEntry | null {
  if (detail.kind !== 'regex') return null;
  const result = regexEntrySchemaV1.safeParse(parseCompleteSource(detail));
  return result.success ? result.data : null;
}

/** Script details are parsed as data only; oversized or malformed sources stay paginated text. */
function parseScriptDetail(
  detail: ConsumerReleaseEntrySourcePageV1,
): ScriptEntryV1 | null {
  if (detail.kind !== 'script') return null;
  const result = scriptEntrySchemaV1.safeParse(parseCompleteSource(detail));
  return result.success ? result.data : null;
}

function formatDepthRange(
  minDepth: RegexEntry['minDepth'],
  maxDepth: RegexEntry['maxDepth'], t: MessageTranslator = englishTranslation
): string {
  const min = minDepth === null || minDepth < 0 ? t("unlimited") : String(minDepth);
  const max = maxDepth === null ? t("unlimited") : String(maxDepth);
  return `${min} ~ ${max}`;
}

function KeywordRow({
  keywords,
  label,
}: Readonly<{ keywords: readonly string[]; label: string }>) {
  if (keywords.length === 0) return null;
  return (
    <div className="c-facts__row">
      <dt>{label}</dt>
      <dd>
        <span className="c-pub-chip-row">
          {keywords.map((keyword) => (
            <span className="c-pub-chip" key={keyword}>{keyword}</span>
          ))}
        </span>
      </dd>
    </div>
  );
}

function EntryDetailSettings({
  children,
  entryId,
}: Readonly<{
  children: React.ReactNode;
  entryId: string;
}>) {
  const t = useTranslations(registryMessages);
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{t("detailed_settings")}</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{t("entry_id")}</dt>
          <dd><code>{entryId}</code></dd>
        </div>
        {children}
      </dl>
    </details>
  );
}

function EntryModalSummaryHead({
  children,
  kindLabel,
  title,
}: Readonly<{
  children?: React.ReactNode;
  kindLabel: string;
  title: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{kindLabel}</span>
      <h1 className="c-workshop-modal__title">{title}</h1>
      {children}
    </header>
  );
}

function WorkshopEntryHeaderMeta({
  entity,
}: Readonly<{
  entity: WorkshopEntryDocument;
}>) {
  const t = useTranslations(registryMessages);
  const { worldbook } = entity;
  const isRecursionSafe =
    worldbook.extensions.exclude_recursion === true &&
    worldbook.extensions.prevent_recursion === true;
  return (
    <div className="c-pub-entry-modal__badges">
      <Badge variant={worldbook.enabled ? 'secondary' : 'outline'}>
        {worldbook.enabled ? t("enable") : t("deactivate")}
      </Badge>
      {worldbook.constant ? (
        <Badge variant="outline">{t("constant")}</Badge>
      ) : null}
      {worldbook.selective ? (
        <Badge variant="outline">{t("selective")}</Badge>
      ) : null}
      {isRecursionSafe ? (
        <Badge variant="outline">{t("recursion_disabled")}</Badge>
      ) : (
        <Badge variant="default">{t("enable_recursive_activation")}</Badge>
      )}
    </div>
  );
}

function WorkshopEntrySummaryMeta({
  entity,
}: Readonly<{
  entity: WorkshopEntryDocument;
}>) {
  const { keys } = entity.worldbook;
  return keys.length > 0 ? (
    <div className="c-pub-chip-row">
      {keys.map((keyword) => (
        <span className="c-pub-chip" key={keyword}>{keyword}</span>
      ))}
    </div>
  ) : null;
}

function WorkshopEntrySettings({
  entryId,
  entity,
}: Readonly<{
  entryId: string;
  entity: WorkshopEntryDocument;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const { worldbook } = entity;
  return (
    <EntryDetailSettings entryId={entryId}>
      <KeywordRow keywords={worldbook.secondary_keys} label={t("secondary_keywords")} />
      {worldbook.comment === '' ? null : (
        <div className="c-facts__row">
          <dt>{t("comment")}</dt>
          <dd>{worldbook.comment}</dd>
        </div>
      )}
      <div className="c-facts__row">
        <dt>{t("insertion_position")}</dt>
        <dd>{worldbookPositionLabelsForLocale(locale)[worldbook.extensions.position]}</dd>
      </div>
      <div className="c-facts__row">
        <dt>{t("insertion_order")}</dt>
        <dd>{worldbook.insertion_order}</dd>
      </div>
      <div className="c-facts__row">
        <dt>{t("exclude_recursive_scanning")}</dt>
        <dd>{worldbook.extensions.exclude_recursion ? t("on") : t("off")}</dd>
      </div>
      <div className="c-facts__row">
        <dt>{t("prevent_recursive_triggers")}</dt>
        <dd>{worldbook.extensions.prevent_recursion ? t("on") : t("off")}</dd>
      </div>
      {worldbook.extensions.useProbability ? (
        <div className="c-facts__row">
          <dt>{t("trigger_probability")}</dt>
          <dd>{worldbook.extensions.probability}%</dd>
        </div>
      ) : null}
    </EntryDetailSettings>
  );
}

function RegexEntryModalContent({
  detail,
  regex,
}: Readonly<{
  detail: ConsumerReleaseEntryDetailPageV1;
  regex: RegexEntry;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <div className="c-pub-entry-detail">
      <div className="c-pub-entry-detail__field">
        <h2>{t("find_regex")}</h2>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>{t("replace_with")}</h2>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <EntryDetailSettings entryId={detail.entryId}>
        <div className="c-facts__row">
          <dt>{t("applies_to")}</dt>
          <dd>
            {regex.placement
              .map((placement) => regexPlacementLabelsForLocale(locale)[placement] ?? String(placement))
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{t("depth_range")}</dt>
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth, t)}</dd>
        </div>
      </EntryDetailSettings>
    </div>
  );
}

interface EntryModalProps {
  detail: ConsumerReleaseEntryDetailPageV1;
  detailOffsetCount: number;
  /** Entry inventory display name used as the modal title during source fallback. */
  entryLabel?: string;
  pending: boolean;
  onClose(): void;
  onPrevious(): void;
  onNext(): void;
}

/**
 * Entry previews render projected character/worldbook ModalAssets through shared media and Markdown. Regex and
 * Tavern Helper scripts use structured source summaries (script code stays inert text); oversized entries fall back
 * to paginated source.
 */
export function EntryModal({
  detail,
  detailOffsetCount,
  entryLabel,
  onClose,
  onNext,
  onPrevious,
  pending,
}: EntryModalProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const parsedRegex = useMemo(() => (
    detail.presentation === 'source' ? parseRegexDetail(detail) : null
  ), [detail]);
  const parsedScript = useMemo(() => (
    detail.presentation === 'source' ? parseScriptDetail(detail) : null
  ), [detail]);

  if (detail.presentation === 'opening-preset') {
    const { preset } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={preset.displayName}
        resetKey={`opening-preset:${detail.entryId}`}
        onRequestClose={onClose}
        dialogClassName="c-workshop-modal"
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead kindLabel={t("opening_presets")} title={preset.displayName}>
            <Badge variant="outline">
              {preset.scope === 'complete' ? t("full_opening_value_mode", { value1: openingModeLabel(preset.values.mode, locale) }) : t("partial_combination")}
            </Badge>
          </EntryModalSummaryHead>
        )}
      >
        <OpeningPresetDetails preset={preset} />
      </ModalEntryLayout>
    );
  }

  if (detail.presentation === 'modal') {
    return (
      <WorkshopEntryModalContent
        asset={detail.asset}
        allowedImageUrls={detail.allowedImageUrls}
        onRequestClose={onClose}
        renderBodySupplement={(data) => (
          <WorkshopEntrySettings
            entryId={detail.entryId}
            entity={data.document}
          />
        )}
        renderHeaderMeta={(data) => (
          <WorkshopEntryHeaderMeta entity={data.document} />
        )}
        renderSummaryMeta={(data) => (
          <WorkshopEntrySummaryMeta entity={data.document} />
        )}
      />
    );
  }

  if (parsedScript !== null) {
    const script = parsedScript;
    return (
      <ModalEntryLayout
        ariaLabel={script.name}
        resetKey={detail.entryId}
        onRequestClose={onClose}
        dialogClassName="c-workshop-modal"
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead
            kindLabel={entryKindLabelsForLocale(locale).script}
            title={script.name}
          >
            <div className="c-pub-entry-modal__badges">
              <Badge variant={script.enabled ? 'secondary' : 'outline'}>
                {script.enabled ? t("enabled_by_default") : t("disabled_by_default")}
              </Badge>
            </div>
          </EntryModalSummaryHead>
        )}
      >
        <ScriptEntryDetails
          fragmentIdPrefix={`workshop-modal-${detail.entryId}-`}
          script={script}
        >
          <div className="c-facts__row">
            <dt>{t("entry_id")}</dt>
            <dd><code>{detail.entryId}</code></dd>
          </div>
        </ScriptEntryDetails>
      </ModalEntryLayout>
    );
  }

  if (parsedRegex === null) {
    const fallbackTitle = entryLabel ?? detail.entryId;
    return (
      <ModalEntryLayout
        ariaLabel={fallbackTitle}
        resetKey={detail.entryId}
        onRequestClose={onClose}
        dialogClassName="c-workshop-modal"
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead
            kindLabel={entryKindLabelsForLocale(locale)[detail.kind]}
            title={fallbackTitle}
          />
        )}
      >
        <ConsumerReleaseTextFragment
          caption={t("entry_source_value", { value1: formatBytes(detail.page.totalByteLength, locale) })}
          nextOffset={detail.page.nextOffset}
          pending={pending}
          previousAvailable={detailOffsetCount > 1}
          source={detail.page.source}
          onPrevious={onPrevious}
          onNext={onNext}
        />
      </ModalEntryLayout>
    );
  }

  const regex = parsedRegex;
  return (
    <ModalEntryLayout
      ariaLabel={regex.scriptName}
      resetKey={detail.entryId}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead
          kindLabel={entryKindLabelsForLocale(locale).regex}
          title={regex.scriptName}
        >
          <div className="c-pub-entry-modal__badges">
            <Badge variant={regex.disabled ? 'outline' : 'secondary'}>
              {regex.disabled ? t("deactivate") : t("enable")}
            </Badge>
            {regex.runOnEdit ? (
              <Badge variant="outline">{t("run_on_edit")}</Badge>
            ) : null}
            {regex.markdownOnly ? (
              <Badge variant="outline">{t("markdown_only")}</Badge>
            ) : null}
            {regex.promptOnly ? (
              <Badge variant="outline">{t("prompt_only")}</Badge>
            ) : null}
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <RegexEntryModalContent detail={detail} regex={regex} />
    </ModalEntryLayout>
  );
}
