'use client';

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
  entryKindLabels,
  formatBytes,
  regexPlacementLabels,
  worldbookPositionLabels,
} from '@/modules/registry/domain/presentation';
import { OPENING_MODE_LABELS } from '@/modules/content/domain/opening-preset-fields';
import { OpeningPresetDetails } from '@/modules/registry/ui/OpeningPresetValues';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';

import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

type WorkshopEntryDocument = WorkshopModalAssetDataV4['document'];
type RegexEntry = ReturnType<typeof regexEntrySchemaV1.parse>;
type ConsumerReleaseEntrySourcePageV1 = Extract<
  ConsumerReleaseEntryDetailPageV1,
  Readonly<{ presentation: 'source' }>
>;

/**
 * 仅当详情首页即完整 JSON(无需分页)时按当前结构契约解析;
 * 分页或解析失败时回退到原文视图。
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
  maxDepth: RegexEntry['maxDepth'],
): string {
  const min = minDepth === null || minDepth < 0 ? '不限' : String(minDepth);
  const max = maxDepth === null ? '不限' : String(maxDepth);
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
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>详细设置</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>条目编号</dt>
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
  const { worldbook } = entity;
  const isRecursionSafe =
    worldbook.extensions.exclude_recursion === true &&
    worldbook.extensions.prevent_recursion === true;
  return (
    <div className="c-pub-entry-modal__badges">
      <RegistryBadge tone={worldbook.enabled ? 'secondary' : 'outline'}>
        {worldbook.enabled ? '启用' : '停用'}
      </RegistryBadge>
      {worldbook.constant ? (
        <RegistryBadge tone="outline">常驻</RegistryBadge>
      ) : null}
      {worldbook.selective ? (
        <RegistryBadge tone="outline">选择性</RegistryBadge>
      ) : null}
      {isRecursionSafe ? (
        <RegistryBadge tone="outline">递归已禁用</RegistryBadge>
      ) : (
        <RegistryBadge tone="default">开启递归激活</RegistryBadge>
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
  const { worldbook } = entity;
  return (
    <EntryDetailSettings entryId={entryId}>
      <KeywordRow keywords={worldbook.secondary_keys} label="次要关键词" />
      {worldbook.comment === '' ? null : (
        <div className="c-facts__row">
          <dt>备注</dt>
          <dd>{worldbook.comment}</dd>
        </div>
      )}
      <div className="c-facts__row">
        <dt>插入位置</dt>
        <dd>{worldbookPositionLabels[worldbook.extensions.position]}</dd>
      </div>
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
      <EntryDetailSettings entryId={detail.entryId}>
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
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth)}</dd>
        </div>
      </EntryDetailSettings>
    </div>
  );
}

export interface ConsumerReleaseEntryModalProps {
  detail: ConsumerReleaseEntryDetailPageV1;
  detailOffsetCount: number;
  /** 条目清单行的展示名;分页原文回退时用于模态标题。 */
  entryLabel?: string;
  pending: boolean;
  onClose(): void;
  onPrevious(): void;
  onNext(): void;
}

/**
 * 条目预览模态:服务端投影的 character/worldbook ModalAsset 直接进入
 * 共享媒体与 Markdown owner;Regex 保持结构化源码摘要,超长条目回退分页原文。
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
          <EntryModalSummaryHead kindLabel="开局预设" title={preset.displayName}>
            <RegistryBadge tone="outline">
              {preset.scope === 'complete' ? `完整开局 · ${OPENING_MODE_LABELS[preset.values.mode]}模式` : '局部组合'}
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
            kindLabel={entryKindLabels[detail.kind]}
            title={fallbackTitle}
          />
        )}
      >
        <ConsumerReleaseTextFragment
          caption={`条目原文，${formatBytes(detail.page.totalByteLength)}`}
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
          kindLabel={entryKindLabels.regex}
          title={regex.scriptName}
        >
          <div className="c-pub-entry-modal__badges">
            <RegistryBadge tone={regex.disabled ? 'outline' : 'secondary'}>
              {regex.disabled ? '停用' : '启用'}
            </RegistryBadge>
            {regex.runOnEdit ? (
              <RegistryBadge tone="outline">编辑时运行</RegistryBadge>
            ) : null}
            {regex.markdownOnly ? (
              <RegistryBadge tone="outline">仅 Markdown</RegistryBadge>
            ) : null}
            {regex.promptOnly ? (
              <RegistryBadge tone="outline">仅提示词</RegistryBadge>
            ) : null}
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <RegexEntryModalContent detail={detail} regex={regex} />
    </ModalEntryLayout>
  );
}
