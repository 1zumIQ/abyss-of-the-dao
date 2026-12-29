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
import { startTransition, useId, useState } from 'react';
import * as Effect from 'effect/Effect';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  type LocalPreviewReplacementBody,
  type LocalPreviewRestoreChanges,
  type LocalPreviewInteractionEntryContentDetailV1,
} from '@daoyuan/previewer/view-model';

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
  /** Reports a failed read and returns its copyable report; null when a newer read replaced it. */
  reportFailure(error: unknown): string | null;
}>;

interface LocalPreviewEntryContentDiffProps {
  request: LocalPreviewPackageEntryRequestV1;
  loadDetail: LocalPreviewEntryContentLoaders['loadEntryContent'];
  reportFailure: LocalPreviewEntryContentLoaders['reportFailure'];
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

type DetailState =
  | Readonly<{ requestKey: string; status: 'loading'; detail: null }>
  | Readonly<{
    requestKey: string;
    status: 'ready';
    detail: LocalPreviewInteractionEntryContentDetailV1;
  }>
  | Readonly<{ requestKey: string; status: 'failed'; detail: null; report: string | null }>;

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
  const requestKey = `${packageId}\u0000${version}\u0000${entryId}`;
  const [state, setState] = useState<DetailState>({
    requestKey,
    status: 'loading',
    detail: null,
  });
  const visibleState: DetailState = state.requestKey === requestKey
    ? state
    : { requestKey, status: 'loading', detail: null };

  if (checking && visibleState.status === 'failed') setState({ requestKey, status: 'loading', detail: null });
  const loaded = visibleState.status === 'ready';

  // Unmounting or another entry interrupts the load and aborts its request.
  useScopedEffect(() => (checking || loaded ? undefined : Effect.tryPromise({
    try: (signal) => loadDetail({ packageId, version, entryId }, { signal }),
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (detail) => {
      startTransition(() => {
        React.addTransitionType('preview-entry');
        setState({ requestKey, status: 'ready', detail });
      });
    },
    onFailure: (error) => {
      const report = reportFailure(error);
      startTransition(() => {
        React.addTransitionType('preview-entry');
        setState({ requestKey, status: 'failed', detail: null, report });
      });
    },
  }))), [checking, entryId, loadDetail, loaded, packageId, reportFailure, requestKey, version]);

  return (
    <section
      aria-labelledby={headingId}
      className={styles.entryDetail}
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

      {visibleState.status === 'loading' ? (
        <>
          <p aria-live="polite" className="sr-only">{t("loading_content")}</p>
          <div aria-hidden className={styles.entryDetail__skeleton}>
            <span />
            <span />
            <span />
          </div>
        </>
      ) : visibleState.status === 'failed' ? (
        <div className={styles.entryDetail__failure}>
          {/* Collapsing and reopening issues a fresh bounded read. */}
          <DetailFailure
            message={t("content_is_temporarily_unavailable_collapse_and_reopen_this_entry_if_i")}
            report={visibleState.report}
          />
        </div>
      ) : visibleState.detail.fields.length === 0 ? (
        <p className={styles.entryDetail__empty}>{t("no_content_to_compare")}</p>
      ) : (
        <div className={styles.entryDetail__fields}>
          {visibleState.detail.fields.map((field) => (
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
