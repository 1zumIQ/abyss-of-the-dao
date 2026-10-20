'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useMemo } from 'react';

import {
  type WorkshopModalAssetDataV4,
} from '@daoyuan/catalog/modal/asset';
import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';

import { regexEntrySchemaV1 } from '@/modules/content/domain';
import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import {
  entryKindLabelsForLocale,
  formatBytes,
  regexPlacementLabelsForLocale,
  worldbookPositionLabelsForLocale,
} from '@/modules/registry/domain/presentation';
import { openingModeLabel } from '@/modules/content/domain/opening-preset-fields';
import { OpeningPresetDetails } from '@/modules/registry/ui/OpeningPresetValues';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';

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

/**
 * Parse structured entry details only when the first page contains complete JSON. Pagination or parsing failures
 * fall back to the source view.
 */
function parseRegexDetail(
  detail: ConsumerReleaseEntrySourcePageV1,
): RegexEntry | null {
  if (detail.kind !== 'regex') return null;
  if (detail.page.offset !== 0 || detail.page.nextOffset !== null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(detail.page.source);
  } catch {
    return null;
  }
  const result = regexEntrySchemaV1.safeParse(raw);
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
      <RegistryBadge tone={worldbook.enabled ? 'secondary' : 'outline'}>
        {worldbook.enabled ? t("enable") : t("deactivate")}
      </RegistryBadge>
      {worldbook.constant ? (
        <RegistryBadge tone="outline">{t("constant")}</RegistryBadge>
      ) : null}
      {worldbook.selective ? (
        <RegistryBadge tone="outline">{t("selective")}</RegistryBadge>
      ) : null}
      {isRecursionSafe ? (
        <RegistryBadge tone="outline">{t("recursion_disabled")}</RegistryBadge>
      ) : (
        <RegistryBadge tone="default">{t("enable_recursive_activation")}</RegistryBadge>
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

export interface ConsumerReleaseEntryModalProps {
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
 * Entry previews render projected character/worldbook ModalAssets through shared media and Markdown. Regex uses
 * structured source summaries; oversized entries fall back to paginated source.
 */
export function ConsumerReleaseEntryModal({
  detail,
  detailOffsetCount,
  entryLabel,
  onClose,
  onNext,
  onPrevious,
  pending,
}: ConsumerReleaseEntryModalProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const parsedRegex = useMemo(() => (
    detail.presentation === 'source' ? parseRegexDetail(detail) : null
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
            <RegistryBadge tone="outline">
              {preset.scope === 'complete' ? t("full_opening_value_mode", { value1: openingModeLabel(preset.values.mode, locale) }) : t("partial_combination")}
            </RegistryBadge>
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
            <RegistryBadge tone={regex.disabled ? 'outline' : 'secondary'}>
              {regex.disabled ? t("deactivate") : t("enable")}
            </RegistryBadge>
            {regex.runOnEdit ? (
              <RegistryBadge tone="outline">{t("run_on_edit")}</RegistryBadge>
            ) : null}
            {regex.markdownOnly ? (
              <RegistryBadge tone="outline">{t("markdown_only")}</RegistryBadge>
            ) : null}
            {regex.promptOnly ? (
              <RegistryBadge tone="outline">{t("prompt_only")}</RegistryBadge>
            ) : null}
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <RegexEntryModalContent detail={detail} regex={regex} />
    </ModalEntryLayout>
  );
}
