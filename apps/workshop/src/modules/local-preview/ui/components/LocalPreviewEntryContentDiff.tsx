'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import {
  localPreviewInteractionEntryContentDetailSchemaV1,
  type LocalPreviewInteractionEntryContentDetailV1,
} from '@/modules/local-preview/ui/view-model';

import styles from './local-preview-inspector.module.css';

export type LocalPreviewEntryContentDetailRequestV1 = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
}>;

export interface LocalPreviewEntryContentDiffProps {
  request: LocalPreviewEntryContentDetailRequestV1;
  loadDetail(
    request: LocalPreviewEntryContentDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionEntryContentDetailV1>;
  /** 面板标题:条目的人类可读名;原始 entryId 不再作为展示标题。 */
  title: string;
  onClose(): void;
}

type DetailState =
  | Readonly<{ requestKey: string; status: 'loading'; detail: null }>
  | Readonly<{
    requestKey: string;
    status: 'ready';
    detail: LocalPreviewInteractionEntryContentDetailV1;
  }>
  | Readonly<{ requestKey: string; status: 'failed'; detail: null }>;

type FieldPreview = LocalPreviewInteractionEntryContentDetailV1[
  'fields'
][number]['actual'];

type FieldPane = Readonly<{
  key: string;
  label: string;
  preview: FieldPreview;
  tone: 'neutral' | 'warning' | 'gold';
}>;

function previewValue(preview: FieldPreview): string {
  if (preview.status === 'missing') return '未提供';
  if (preview.status === 'unavailable') return '无法确认';
  return preview.preview;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  return `${kib.toFixed(kib < 10 ? 1 : 0)} KB`;
}

function fieldPanes(
  field: LocalPreviewInteractionEntryContentDetailV1['fields'][number],
): readonly FieldPane[] {
  return [
    {
      key: 'actual',
      label: '已安装',
      preview: field.actual,
      tone: field.actualChangedFromOriginal === true ? 'warning' : 'neutral',
    },
    { key: 'original', label: '原版', preview: field.original, tone: 'neutral' },
    ...(field.proposedChangedFromActual === true
      ? [{
        key: 'proposed',
        label: '调整后',
        preview: field.proposed,
        tone: 'gold' as const,
      }]
      : []),
  ];
}

export function LocalPreviewEntryContentDiff({
  request,
  loadDetail,
  title,
  onClose,
}: LocalPreviewEntryContentDiffProps) {
  const headingId = useId();
  const { packageId, version, entryId } = request;
  const requestKey = `${packageId}\u0000${version}\u0000${entryId}`;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DetailState>({
    requestKey,
    status: 'loading',
    detail: null,
  });
  const visibleState: DetailState = state.requestKey === requestKey
    ? state
    : { requestKey, status: 'loading', detail: null };

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail({ packageId, version, entryId }, {
      signal: controller.signal,
    }).then(
      (detail) => {
        if (controller.signal.aborted) return;
        const parsed = localPreviewInteractionEntryContentDetailSchemaV1.safeParse(detail);
        setState(parsed.success
          ? { requestKey, status: 'ready', detail: parsed.data }
          : { requestKey, status: 'failed', detail: null });
      },
      () => {
        if (!controller.signal.aborted) {
          setState({ requestKey, status: 'failed', detail: null });
        }
      },
    );
    return () => controller.abort();
  }, [attempt, entryId, loadDetail, packageId, requestKey, version]);

  return (
    <section
      aria-labelledby={headingId}
      className={styles.entryDetail}
    >
      <header className={styles.entryDetail__head}>
        <div className={styles.entryDetail__heading}>
          <Badge variant="outline">内容变化</Badge>
          <h4 id={headingId}>{title}</h4>
        </div>
        <Button
          aria-label="收起内容变化"
          onClick={onClose}
          size="icon-xs"
          type="button"
          variant="ghost"
        >
          <X />
        </Button>
      </header>
      <p className={styles.entryDetail__note}>
        这里只比较可以安全显示的内容。
      </p>

      {visibleState.status === 'loading' ? (
        <>
          <p aria-live="polite" className="sr-only">正在读取内容…</p>
          <div aria-hidden className={styles.entryDetail__skeleton}>
            <span />
            <span />
            <span />
          </div>
        </>
      ) : visibleState.status === 'failed' ? (
        <div className={styles.entryDetail__failure} role="alert">
          <p>暂时无法读取，请重试。</p>
          <Button
            onClick={() => {
              setState({ requestKey, status: 'loading', detail: null });
              setAttempt((current) => current + 1);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            重试
          </Button>
        </div>
      ) : visibleState.detail.fields.length === 0 ? (
        <p className={styles.entryDetail__empty}>没有可比较的内容。</p>
      ) : (
        <div className={styles.entryDetail__fields}>
          {visibleState.detail.fields.map((field) => (
            <article className={styles.entryField} key={field.fieldId}>
              <header className={styles.entryField__head}>
                <h5>{field.label}</h5>
                {field.proposedChangedFromActual === true ? (
                  <Badge variant="secondary">已调整</Badge>
                ) : field.actualChangedFromOriginal === true ? (
                  <Badge variant="outline">本地有修改</Badge>
                ) : null}
              </header>
              <div className={styles.entryField__panes}>
                {fieldPanes(field).map((pane) => (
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
                      {previewValue(pane.preview)}
                    </pre>
                  </figure>
                ))}
              </div>
              {field.truncated ? (
                <p className={styles.entryField__truncated}>
                  内容较长，仅显示部分。
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
