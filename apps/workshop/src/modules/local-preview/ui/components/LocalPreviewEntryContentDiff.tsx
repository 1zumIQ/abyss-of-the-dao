'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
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

function previewValue(preview: FieldPreview): string {
  if (preview.status === 'missing') return '未提供';
  if (preview.status === 'unavailable') return '无法核验';
  return preview.preview;
}

export function LocalPreviewEntryContentDiff({
  request,
  loadDetail,
  onClose,
}: LocalPreviewEntryContentDiffProps) {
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
  }, [entryId, loadDetail, packageId, requestKey, version]);

  return (
    <section
      aria-labelledby={headingId}
      className={styles.entryContentDiff}
    >
      <div className={styles.entryContentDiff__head}>
        <div>
          <Badge variant="outline">正文差异</Badge>
          <h4 id={headingId}>{entryId}</h4>
        </div>
        <Button onClick={onClose} size="sm" type="button" variant="ghost">
          收起
        </Button>
      </div>

      {visibleState.status === 'loading' ? (
        <p aria-live="polite" className={styles.entryContentDiff__notice}>
          正在从本地会话读取这一条的受限差异…
        </p>
      ) : visibleState.status === 'failed' ? (
        <p role="alert" className={styles.entryContentDiff__notice}>
          无法读取这项差异；其它本地预览仍然可用。
        </p>
      ) : (
        <>
          <p className={styles.entryContentDiff__notice}>
            这里只显示 ReleaseDocument 控制的字段；名称、标记身份和开关不参与正文比较。
          </p>
          <div className={styles.entryContentDiff__fields}>
            {visibleState.detail.fields.map((field) => (
              <article className={styles.entryContentField} key={field.fieldId}>
                <div className={styles.entryContentField__head}>
                  <h5>{field.label}</h5>
                  {field.proposedChangedFromActual === true ? (
                    <Badge variant="secondary">已调整</Badge>
                  ) : field.actualChangedFromOriginal === true ? (
                    <Badge variant="outline">本地有修改</Badge>
                  ) : null}
                </div>
                <dl className={styles.entryContentField__values}>
                  <div>
                    <dt>已安装</dt>
                    <dd><pre>{previewValue(field.actual)}</pre></dd>
                  </div>
                  <div>
                    <dt>原版</dt>
                    <dd><pre>{previewValue(field.original)}</pre></dd>
                  </div>
                  {field.proposedChangedFromActual === true ? (
                    <div>
                      <dt>调整后</dt>
                      <dd><pre>{previewValue(field.proposed)}</pre></dd>
                    </div>
                  ) : null}
                </dl>
                {field.truncated ? (
                  <p className={styles.entryContentField__truncated}>
                    此字段仅显示受限预览。
                  </p>
                ) : null}
              </article>
            ))}
          </div>
          {visibleState.detail.fields.length === 0 ? (
            <p className={styles.entryContentDiff__notice}>没有可显示的受控字段。</p>
          ) : null}
        </>
      )}
    </section>
  );
}
