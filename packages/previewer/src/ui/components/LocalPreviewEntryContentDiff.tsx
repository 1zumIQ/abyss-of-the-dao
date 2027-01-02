'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { X } from 'lucide-react';
// addTransitionType stays off the named import: when a named react import
// lists it, vinext's dev server sends every react import in the module to its
// canary shim, which keeps only ViewTransition and addTransitionType in the
// browser, so startTransition and the hooks arrived undefined and
// /workshop/configurations crashed. The shim's regex reads comments too.
import * as React from 'react';
import { startTransition, useId } from 'react';

import {
  type LocalPreviewReplacementBody,
  type LocalPreviewRestoreChanges,
  type LocalPreviewInteractionEntryContentDetailV1,
} from '@daoyuan/previewer/view-model';

import { useDetailRead, type ReportReadFailure } from './detail-read';
import { DetailFailure } from './DetailFailure';
import styles from './local-preview-inspector.module.css';

type MessageTranslator = (key: keyof typeof localPreviewExplorerMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewExplorerMessages, DEFAULT_LOCALE, key, params);

type LocalPreviewPackageEntryRequestV1 = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
}>;

export type LoadDetail<Request, Detail> = (request: Request, options: Readonly<{ signal: AbortSignal }>) => Promise<Detail>;

/** Reads one entry's selected content when its panel opens. */
export type LocalPreviewEntryContentLoaders = Readonly<{
  /** A package entry against its installed version and original. */
  loadEntryContent: LoadDetail<LocalPreviewPackageEntryRequestV1, LocalPreviewInteractionEntryContentDetailV1>;
  /** A built-in or patched entry's combined body against the original. */
  loadReplacementBody: LoadDetail<Pick<LocalPreviewReplacementBody, 'target'>, LocalPreviewReplacementBody>;
  /** What an entry's planned restore changes. */
  loadRestoreChanges: LoadDetail<Pick<LocalPreviewRestoreChanges, 'target'>, LocalPreviewRestoreChanges>;
  reportFailure: ReportReadFailure;
}>;

interface LocalPreviewEntryContentDiffProps {
  request: LocalPreviewPackageEntryRequestV1;
  loadDetail: LocalPreviewEntryContentLoaders['loadEntryContent'];
  reportFailure: ReportReadFailure;
  /** Human-readable entry title; the raw entryId is not a display title. */
  title: string;
  onClose(): void;
  /** While the preview is checking, a pending read waits and starts again afterwards. */
  checking: boolean;
}

export const contentFieldLabelKeys = {
  "worldbook.keys": "field_worldbook_keys",
  "character.worldbook.keys": "field_worldbook_keys",
  "worldbook.secondary_keys": "field_worldbook_secondary_keys",
  "character.worldbook.secondary_keys": "field_worldbook_secondary_keys",
  "worldbook.content": "field_worldbook_content",
  "character.worldbook.content": "field_worldbook_content",
  "worldbook.constant": "field_worldbook_constant",
  "character.worldbook.constant": "field_worldbook_constant",
  "worldbook.selective": "field_worldbook_selective",
  "character.worldbook.selective": "field_worldbook_selective",
  "worldbook.insertion_order": "field_worldbook_insertion_order",
  "character.worldbook.insertion_order": "field_worldbook_insertion_order",
  "worldbook.position": "field_worldbook_position",
  "character.worldbook.position": "field_worldbook_position",
  "worldbook.use_regex": "field_worldbook_use_regex",
  "character.worldbook.use_regex": "field_worldbook_use_regex",
  "worldbook.extensions": "field_worldbook_extensions",
  "character.worldbook.extensions": "field_worldbook_extensions",
  "regex.runOnEdit": "field_regex_runOnEdit",
  "regex.findRegex": "field_regex_findRegex",
  "regex.trimStrings": "field_regex_trimStrings",
  "regex.replaceString": "field_regex_replaceString",
  "regex.placement": "field_regex_placement",
  "regex.substituteRegex": "field_regex_substituteRegex",
  "regex.minDepth": "field_regex_minDepth",
  "regex.maxDepth": "field_regex_maxDepth",
  "regex.markdownOnly": "field_regex_markdownOnly",
  "regex.promptOnly": "field_regex_promptOnly",
  "script.name": "field_script_name",
  "script.content": "field_script_content",
  "script.info": "field_script_info",
  "script.button": "field_script_button",
  "script.data": "field_script_data",
  "script.export_with": "field_script_export_with",
} as const satisfies Record<LocalPreviewInteractionEntryContentDetailV1['fields'][number]['fieldId'], keyof typeof localPreviewExplorerMessages.en>;

/** Shows a settled read as the preview entry's view transition. */
function commitRead(update: () => void): void {
  startTransition(() => {
    React.addTransitionType('preview-entry');
    update();
  });
}

type FieldPreview = LocalPreviewInteractionEntryContentDetailV1[
  'fields'
][number]['actual'];

type FieldPane = Readonly<{
  key: string;
  label: string;
  preview: FieldPreview;
  tone: 'neutral' | 'warning' | 'gold';
}>;

function previewValue(preview: FieldPreview, t: MessageTranslator = englishTranslation): string {
  if (preview.status === 'missing') return t("not_provided");
  if (preview.status === 'unavailable') return t("cannot_verify");
  return preview.preview;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  return `${kib.toFixed(kib < 10 ? 1 : 0)} KB`;
}

function fieldPanes(
  field: LocalPreviewInteractionEntryContentDetailV1['fields'][number], t: MessageTranslator = englishTranslation
): readonly FieldPane[] {
  return [
    {
      key: 'actual',
      label: t("installed"),
      preview: field.actual,
      tone: field.actualChangedFromOriginal === true ? 'warning' : 'neutral',
    },
    { key: 'original', label: t("original"), preview: field.original, tone: 'neutral' },
    ...(field.proposedChangedFromActual === true
      ? [{
        key: 'proposed',
        label: t("adjusted_35"),
        preview: field.proposed,
        tone: 'gold' as const,
      }]
      : []),
  ];
}

export function LocalPreviewEntryContentDiff({
  request,
  loadDetail,
  reportFailure,
  title,
  onClose,
  checking,
}: LocalPreviewEntryContentDiffProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const headingId = useId();
  const { packageId, version, entryId } = request;
  const { read, retry } = useDetailRead(`${packageId}\u0000${version}\u0000${entryId}`, {
    load: signal => loadDetail({ packageId, version, entryId }, { signal }),
    reportFailure,
    checking,
    commit: commitRead,
  });

  return (
    <section
      aria-labelledby={headingId}
      className={styles.entryDetail}
      tabIndex={-1}
    >
      <header className={styles.entryDetail__head}>
        <div className={styles.entryDetail__heading}>
          <Badge variant="outline">{t('content_changes')}</Badge>
          <h4 id={headingId}>{title}</h4>
        </div>
        <Button
          aria-label={t("collapse_content_changes")}
          onClick={onClose}
          size="icon-xs"
          type="button"
          variant="ghost"
        >
          <X />
        </Button>
      </header>
      <p className={styles.entryDetail__note}>
        {t("only_content_that_can_be_displayed_safely_is_compared_here")}</p>

      {read.status === 'loading' ? (
        <>
          <p aria-live="polite" className="sr-only">{t("loading_content")}</p>
          <div aria-hidden className={styles.entryDetail__skeleton}>
            <span />
            <span />
            <span />
          </div>
        </>
      ) : read.status === 'failed' ? (
        <div className={styles.entryDetail__failure}>
          <DetailFailure failure={read} message={t("content_could_not_be_loaded")} onRetry={retry} />
        </div>
      ) : read.detail.fields.length === 0 ? (
        <p className={styles.entryDetail__empty}>{t("no_content_to_compare")}</p>
      ) : (
        <div className={styles.entryDetail__fields}>
          {read.detail.fields.map((field) => (
            <article className={styles.entryField} key={field.fieldId}>
              <header className={styles.entryField__head}>
                <h5>{t(contentFieldLabelKeys[field.fieldId])}</h5>
                {field.proposedChangedFromActual === true ? (
                  <Badge variant="secondary">{t("adjusted_35")}</Badge>
                ) : field.actualChangedFromOriginal === true ? (
                  <Badge variant="outline">{t("locally_modified")}</Badge>
                ) : null}
              </header>
              <div className={styles.entryField__panes}>
                {fieldPanes(field, t).map((pane) => (
                  <figure
                    className={styles.entryPane}
                    data-tone={pane.tone}
                    key={pane.key}
                  >
                    <figcaption className={styles.entryPane__caption}>
                      <span aria-hidden className={styles.entryPane__dot} />
                      <span className={styles.entryPane__label}>{pane.label}</span>
                      {pane.preview.status === 'value' ? (
                        <span className={styles.entryPane__size}>
                          {formatBytes(pane.preview.utf8Bytes)}
                        </span>
                      ) : null}
                    </figcaption>
                    <pre
                      className={styles.entryPane__value}
                      data-placeholder={pane.preview.status !== 'value' || undefined}
                    >
                      {previewValue(pane.preview, t)}
                    </pre>
                  </figure>
                ))}
              </div>
              {field.truncated ? (
                <p className={styles.entryField__truncated}>
                  {t("this_content_is_long_only_part_is_shown")}</p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
