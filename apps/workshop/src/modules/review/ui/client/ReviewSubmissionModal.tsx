'use client';

import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
} from '@daoyuan/catalog/modal/frame';
import {
  ModalPortraitControls,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/catalog/modal/portrait-controls';
import { ArrowRight } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import {
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
  type RegexEntryV1,
  type WorldbookEntityV1,
} from '@/modules/content/domain';
import { OPENING_MODE_LABELS } from '@/modules/content/domain/opening-preset-fields';
import type {
  ReviewSubmissionEntryRawTransportV1,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';
import { OpeningPresetDetails } from '@/modules/registry/ui/OpeningPresetValues';
import { SafeMarkdown } from '@/modules/registry/ui/SafeMarkdown';
import { ConsumerReleaseTextFragment } from '@/modules/registry/ui/client/ConsumerReleaseTextFragment';
import {
  renderWorkshopModalImage,
  renderWorkshopModalPreviewImage,
} from '@/modules/registry/ui/client/workshop-modal-images';
import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';
import { ReviewEntryView } from '@/modules/review/ui/display/ReviewEntryView';
import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

import '@/modules/registry/ui/workshop-modal.css';

type OpeningPresetSection = Extract<
  ReviewSubmissionSectionTransportV2,
  { kind: 'opening-preset' }
>;
type ReviewStyleSection = Extract<
  ReviewSubmissionSectionTransportV2,
  { kind: 'style' }
>;

/** 模态承载的详情;由取数所有者解析后传入,模态自身不发请求。 */
export type ReviewSubmissionModalDetail =
  | Readonly<{
      kind: 'entry';
      entryId: string;
      raw: ReviewSubmissionEntryRawTransportV1;
    }>
  | Readonly<{
      kind: 'opening-preset';
      entryId: string;
      preset: OpeningPresetSection['preset'];
    }>
  | Readonly<{ kind: 'style'; section: ReviewStyleSection }>;

export interface ReviewSubmissionModalProps {
  /** assetId → 审核预览图尺寸;来自图片分区摘要,缺失时允许无尺寸。 */
  assetPreviewById: ReadonlyMap<string, { width: number; height: number }>;
  detail: ReviewSubmissionModalDetail | null;
  failed: boolean;
  onClose(): void;
  onRetry(): void;
  submissionId: string;
  /** 行清单标签;加载中与解析回退时的标题兜底。 */
  title: string;
}

type ReviewModalImage = Readonly<{
  url: string;
  theme: string;
  tags: readonly string[];
  comment?: string;
  width?: number;
  height?: number;
}>;

function reviewAssetPreviewUrl(submissionId: string, assetId: string): string {
  return `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`;
}

function parseRegex(raw: ReviewSubmissionEntryRawTransportV1): RegexEntryV1 | null {
  if (raw.type !== 'regex') return null;
  const result = regexEntrySchemaV1.safeParse(raw.content);
  return result.success ? result.data : null;
}

function parseEntity(
  raw: ReviewSubmissionEntryRawTransportV1,
): WorldbookEntityV1 | null {
  if (raw.type === 'regex') return null;
  const result = worldbookEntitySchemaV1.safeParse(raw.content);
  return result.success ? result.data : null;
}

function ModalSummaryHead({
  badge,
  children,
  title,
}: Readonly<{
  badge: string;
  children?: ReactNode;
  title: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{badge}</span>
      <h1 className="c-workshop-modal__title">{title}</h1>
      {children}
    </header>
  );
}

function EntrySummaryBadges({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const { worldbook } = entity;
  const recursionSafe = worldbook.extensions.exclude_recursion === true
    && worldbook.extensions.prevent_recursion === true;
  return (
    <div className="c-pub-entry-modal__badges">
      <Badge variant={worldbook.enabled ? 'secondary' : 'destructive'}>
        {worldbook.enabled ? '启用' : '停用'}
      </Badge>
      {worldbook.constant ? <Badge variant="outline">常驻</Badge> : null}
      {worldbook.selective ? <Badge variant="outline">选择性</Badge> : null}
      {recursionSafe ? (
        <Badge variant="outline">递归已禁用</Badge>
      ) : (
        <Badge variant="destructive">开启递归激活</Badge>
      )}
    </div>
  );
}

function EntrySettings({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const { worldbook } = entity;
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>详细设置</summary>
      <dl className="c-facts">
        {worldbook.secondary_keys.length > 0 ? (
          <div className="c-facts__row">
            <dt>次要关键词</dt>
            <dd>{worldbook.secondary_keys.join('、')}</dd>
          </div>
        ) : null}
        {worldbook.comment === '' ? null : (
          <div className="c-facts__row">
            <dt>备注</dt>
            <dd>{worldbook.comment}</dd>
          </div>
        )}
        <div className="c-facts__row">
          <dt>插入顺序</dt>
          <dd>{worldbook.insertion_order}</dd>
        </div>
        <div className="c-facts__row">
          <dt>排除递归扫描</dt>
          <dd>{worldbook.extensions.exclude_recursion ? '开启' : '关闭'}</dd>
        </div>
        <div className="c-facts__row">
          <dt>阻止递归触发</dt>
          <dd>{worldbook.extensions.prevent_recursion ? '开启' : '关闭'}</dd>
        </div>
        {worldbook.extensions.useProbability ? (
          <div className="c-facts__row">
            <dt>触发概率</dt>
            <dd>{worldbook.extensions.probability}%</dd>
          </div>
        ) : null}
      </dl>
    </details>
  );
}

function RegexSettings({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const regexPlacementLabels: Readonly<
    Record<RegexEntryV1['placement'][number], string>
  > = {
    1: '用户输入',
    2: 'AI 输出',
    3: '快捷指令',
    5: '世界书',
    6: '推理内容',
  };
  const min = regex.minDepth === null || regex.minDepth < 0
    ? '不限'
    : String(regex.minDepth);
  const max = regex.maxDepth === null ? '不限' : String(regex.maxDepth);

  return (
    <details className="c-pub-entry-detail__settings">
      <summary>详细设置</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>作用于</dt>
          <dd>
            {regex.placement
              .map((placement) => regexPlacementLabels[placement] ?? String(placement))
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>深度范围</dt>
          <dd>{min} ~ {max}</dd>
        </div>
      </dl>
    </details>
  );
}

function RegexModalContent({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  return (
    <div className="c-pub-entry-detail">
      <div className="c-pub-entry-detail__field">
        <h2>查找正则</h2>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>替换为</h2>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <RegexSettings regex={regex} />
    </div>
  );
}

function EntryModalBody({
  entity,
  raw,
  submissionId,
}: Readonly<{
  entity: WorldbookEntityV1;
  raw: ReviewSubmissionEntryRawTransportV1;
  submissionId: string;
}>) {
  const { worldbook } = entity;
  return (
    <>
      {worldbook.content.length > 0 ? (
        <SafeMarkdown
          allowedImageUrls={[]}
          className="c-workshop-modal__markdown"
          fragmentIdPrefix={`review-modal-${raw.entryId}-`}
          source={worldbook.content}
        />
      ) : (
        <p className="c-workshop-modal__empty" role="status">此词条暂无正文。</p>
      )}
      <EntrySettings entity={entity} />
      <div>
        <a
          href={`/workshop/api/review/submissions/${submissionId}/entries/${raw.entryId}`}
          rel="noopener"
          target="_blank"
        >
          打开完整条目 JSON
        </a>
      </div>
    </>
  );
}

/**
 * 审核"提交内容"的条目/预设/样式详情模态:与 package 页的条目模态同构
 * (ModalEntryLayout 骨架 + c-workshop-modal 视觉)。角色/世界书带媒体画廊
 * 与 Markdown 正文,图片指向审核私有预览路由;正则/解析失败回退结构化与
 * 原文视图。模态自身不发请求,数据由取数所有者解析注入。
 */
export function ReviewSubmissionModal({
  assetPreviewById,
  detail,
  failed,
  onClose,
  onRetry,
  submissionId,
  title,
}: ReviewSubmissionModalProps) {
  const parsed = useMemo(() => {
    if (detail?.kind !== 'entry') return null;
    return {
      entity: parseEntity(detail.raw),
      regex: parseRegex(detail.raw),
    };
  }, [detail]);

  if (detail === null) {
    const label = failed ? title : '正在读取详情…';
    return (
      <ModalEntryLayout
        ariaLabel={label}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:${title}`}
        summaryClassName="c-workshop-modal__summary"
        summary={<ModalSummaryHead badge="提交内容" title={label} />}
      >
        {failed ? (
          <div className="c-review-failure" role="alert">
            <p>详情暂时无法读取。</p>
            <RefreshActionButton label="重新读取" onClick={onRetry} />
          </div>
        ) : (
          <p className="c-review-message" aria-live="polite" role="status">
            正在读取详情…
          </p>
        )}
      </ModalEntryLayout>
    );
  }

  if (detail.kind === 'opening-preset') {
    const { preset } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={preset.displayName}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:preset:${detail.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <ModalSummaryHead badge="开局预设" title={preset.displayName}>
            <Badge variant="outline">
              {preset.scope === 'complete'
                ? `完整开局 · ${OPENING_MODE_LABELS[preset.values.mode]}模式`
                : '局部组合'}
            </Badge>
          </ModalSummaryHead>
        )}
      >
        <OpeningPresetDetails preset={preset} />
      </ModalEntryLayout>
    );
  }

  if (detail.kind === 'style') {
    const { section } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={section.path}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:style:${section.path}`}
        summaryClassName="c-workshop-modal__summary"
        summary={<ModalSummaryHead badge="样式" title={section.path} />}
      >
        <ConsumerReleaseTextFragment
          caption={`样式原文，${section.sourceByteLength} 字节`}
          nextOffset={null}
          onNext={() => {}}
          onPrevious={() => {}}
          pending={false}
          previousAvailable={false}
          source={section.preview}
        />
        {section.truncated ? (
          <p className="c-review-note">这里只显示部分样式，请打开完整原文查看。</p>
        ) : null}
        <div>
          <a
            href={`/workshop/api/review/submissions/${submissionId}/styles/${section.path}`}
            rel="noopener"
            target="_blank"
          >
            打开完整样式原文
          </a>
        </div>
      </ModalEntryLayout>
    );
  }

  const { raw } = detail;
  if (parsed?.entity) {
    const entity = parsed.entity;
    const images: readonly ReviewModalImage[] = entity.images.map((image) => {
      const dimensions = assetPreviewById.get(image.assetId);
      return {
        comment: image.comment,
        height: dimensions?.height,
        tags: image.tags,
        theme: image.theme,
        url: reviewAssetPreviewUrl(submissionId, image.assetId),
        width: dimensions?.width,
      };
    });
    const media = images.length > 0 ? {
      label: entity.displayName,
      placement: raw.type === 'worldbook' ? ('top' as const) : ('side' as const),
      groups: raw.type === 'character'
        ? projectCharacterModalImageGroups(images)
        : projectDefaultModalImageGroups(images),
      renderImage: renderWorkshopModalImage,
      renderControls: (
        controls: Parameters<typeof ModalPortraitControls>[0]['controls'],
        context: { isMobileViewport: boolean },
      ) => (
        <ModalPortraitControls
          controls={controls}
          isMobileViewport={context.isMobileViewport}
          renderPreviewImage={renderWorkshopModalPreviewImage}
        />
      ),
      fallback: (
        <span
          aria-label={`${entity.displayName} 图片不可用`}
          className="c-workshop-modal__image-fallback"
          role="img"
        >
          {entity.displayName.slice(0, 2)}
        </span>
      ),
    } : undefined;

    return (
      <ModalEntryLayout
        ariaLabel={entity.displayName}
        dialogClassName="c-workshop-modal"
        media={media}
        mobileRevealInSummary
        onRequestClose={onClose}
        resetKey={`review-modal:entry:${raw.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={({ canRevealContent, revealContent }) => (
          <>
            <ModalSummaryHead
              badge={raw.type === 'character' ? '角色' : '世界书'}
              title={entity.displayName}
            >
              <EntrySummaryBadges entity={entity} />
              {canRevealContent ? (
                <button
                  aria-label="展开词条正文"
                  className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action`}
                  title="展开词条正文"
                  type="button"
                  onClick={revealContent}
                >
                  <ArrowRight aria-hidden="true" />
                </button>
              ) : null}
            </ModalSummaryHead>
            {entity.worldbook.keys.length > 0 ? (
              <div className="c-pub-chip-row">
                {entity.worldbook.keys.map((keyword) => (
                  <span className="c-pub-chip" key={keyword}>{keyword}</span>
                ))}
              </div>
            ) : null}
          </>
        )}
      >
        <EntryModalBody entity={entity} raw={raw} submissionId={submissionId} />
      </ModalEntryLayout>
    );
  }

  if (parsed?.regex) {
    const regex = parsed.regex;
    return (
      <ModalEntryLayout
        ariaLabel={regex.scriptName}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:entry:${raw.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <ModalSummaryHead badge="正则脚本" title={regex.scriptName}>
            <div className="c-pub-entry-modal__badges">
              <Badge variant={regex.disabled ? 'destructive' : 'secondary'}>
                {regex.disabled ? '停用' : '启用'}
              </Badge>
              {regex.runOnEdit ? <Badge variant="outline">编辑时运行</Badge> : null}
              {regex.markdownOnly ? <Badge variant="outline">仅 Markdown</Badge> : null}
              {regex.promptOnly ? <Badge variant="outline">仅提示词</Badge> : null}
            </div>
          </ModalSummaryHead>
        )}
      >
        <RegexModalContent regex={regex} />
      </ModalEntryLayout>
    );
  }

  // 结构解析失败:回退到既有的结构化/原始 JSON 只读视图。
  return (
    <ModalEntryLayout
      ariaLabel={title}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={<ModalSummaryHead badge="条目" title={title} />}
    >
      <ReviewEntryView entry={raw} submissionId={submissionId} />
    </ModalEntryLayout>
  );
}
