'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  type WorkshopModalAssetDataV4,
} from '@daoyuan/domain/modal-asset';
import { worldbookRecursionDisabled } from '@daoyuan/domain/entry-content/facts';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';
import {
  entryKindLabelForLocale,
  worldbookPositionLabelsForLocale,
} from '@daoyuan/registry/domain/presentation';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import {
  entryEnabledBadgeVariant,
  entryRecursionBadgeVariant,
} from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { OpeningPresetDetails } from '@daoyuan/release-presentation/ui/OpeningPresetValues';
import { Badge } from '@daoyuan/ui/badge';

import { ConsumerReleaseTextFragment } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseTextFragment';
import { WorkshopEntryModalContent } from '../WorkshopEntryModalContent';
import { EntryDetailSettings, registryEntryKind } from './kinds';

type WorkshopEntryDocument = WorkshopModalAssetDataV4['document'];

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

function WorkshopEntryHeaderMeta({
  entity,
}: Readonly<{
  entity: WorkshopEntryDocument;
}>) {
  const t = useTranslations(registryMessages);
  const { worldbook } = entity;
  const isRecursionSafe = worldbookRecursionDisabled(worldbook.extensions);
  return (
    <>
      <Badge variant={entryEnabledBadgeVariant(worldbook.enabled)}>
        {worldbook.enabled ? t("enable") : t("deactivate")}
      </Badge>
      {worldbook.constant ? (
        <Badge variant="outline">{t("constant")}</Badge>
      ) : null}
      {worldbook.selective ? (
        <Badge variant="outline">{t("selective")}</Badge>
      ) : null}
      <Badge variant={entryRecursionBadgeVariant(isRecursionSafe)}>
        {isRecursionSafe ? t("recursion_disabled") : t("enable_recursive_activation")}
      </Badge>
    </>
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
 * to paginated source. A change to an existing entry shows its target and its ordered patch as paginated source; it
 * has no switch of its own.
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

  if (detail.operation === 'replace') {
    const { target } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={target.entryId}
        resetKey={detail.entryId}
        onRequestClose={onClose}
        dialogClassName="c-workshop-modal"
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead
            kindLabel={entryKindLabelForLocale(detail.kind, locale)}
            title={target.entryId}
          >
            <div className="c-pub-entry-modal__badges">
              <Badge variant="outline">{t("changes_an_existing_entry")}</Badge>
            </div>
          </EntryModalSummaryHead>
        )}
      >
        <div className="c-pub-entry-detail">
          <dl className="c-facts">
            <div className="c-facts__row">
              <dt>{t("target_package")}</dt>
              <dd><code>{target.packageId}</code></dd>
            </div>
            <div className="c-facts__row">
              <dt>{t("target_entry")}</dt>
              <dd><code>{target.entryId}</code></dd>
            </div>
            <div className="c-facts__row">
              <dt>{t("entry_id")}</dt>
              <dd><code>{detail.entryId}</code></dd>
            </div>
          </dl>
          <ConsumerReleaseTextFragment
            caption={t("patch_value", { value1: formatBytes(detail.page.totalByteLength, locale) })}
            nextOffset={detail.page.nextOffset}
            pending={pending}
            previousAvailable={detailOffsetCount > 1}
            source={detail.page.source}
            onPrevious={onPrevious}
            onNext={onNext}
          />
        </div>
      </ModalEntryLayout>
    );
  }

  const sourceModal = registryEntryKind(detail.kind).sourceModal({ detail, onClose });
  if (sourceModal !== null) return sourceModal;

  // Paginated or malformed sources stay paginated text.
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
          kindLabel={entryKindLabelForLocale(detail.kind, locale)}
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
