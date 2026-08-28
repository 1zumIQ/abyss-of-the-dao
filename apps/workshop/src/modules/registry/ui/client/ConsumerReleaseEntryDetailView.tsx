'use client';

import dynamic from 'next/dynamic';

import {
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import type { z } from 'zod';

import { regexEntrySchemaV1 } from '@/modules/content/domain';
import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import {
  formatBytes,
  regexPlacementLabels,
  worldbookPositionLabels,
} from '@/modules/registry/domain/presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';

import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';
import { ReleaseImageGallery } from './ReleaseImageGallery';

const SafeMarkdown = dynamic(() => (
  import('@/modules/registry/ui/SafeMarkdown').then((module) => (
    module.SafeMarkdown
  ))
));

type WorldbookEntity = z.infer<typeof workshopDymodWorldbookEntitySchemaV1>;
type RegexEntry = z.infer<typeof regexEntrySchemaV1>;

type ParsedEntryDetail =
  | Readonly<{ kind: 'worldbook' | 'character'; entity: WorldbookEntity }>
  | Readonly<{ kind: 'regex'; regex: RegexEntry }>
  | null;

/**
 * 仅当详情首页即完整 JSON(无需分页)时按当前结构契约解析;
 * 分页或解析失败时调用方回退到原文视图。
 */
function parseEntryDetail(
  detail: ConsumerReleaseEntryDetailPageV1,
): ParsedEntryDetail {
  if (detail.page.offset !== 0 || detail.page.nextOffset !== null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(detail.page.source);
  } catch {
    return null;
  }
  if (detail.kind === 'regex') {
    const result = regexEntrySchemaV1.safeParse(raw);
    return result.success ? { kind: 'regex', regex: result.data } : null;
  }
  const result = workshopDymodWorldbookEntitySchemaV1.safeParse(raw);
  return result.success ? { kind: detail.kind, entity: result.data } : null;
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

function WorldbookEntryDetail({
  allowedImageUrls,
  entity,
  entryId,
}: Readonly<{
  allowedImageUrls: readonly string[];
  entity: WorldbookEntity;
  entryId: string;
}>) {
  const { worldbook } = entity;
  const galleryImages = entity.images.map((image) => ({
    url: image.url,
    label: image.comment ?? image.theme,
  }));
  return (
    <>
      <div className="c-pub-entry-detail__head">
        <h3 className="c-pub-entry-detail__title">{entity.displayName}</h3>
        <div className="c-pub-entry-detail__badges">
          <RegistryBadge tone={worldbook.enabled ? 'secondary' : 'outline'}>
            {worldbook.enabled ? '启用' : '停用'}
          </RegistryBadge>
          {worldbook.constant ? (
            <RegistryBadge tone="outline">常驻</RegistryBadge>
          ) : null}
          {worldbook.selective ? (
            <RegistryBadge tone="outline">选择性</RegistryBadge>
          ) : null}
        </div>
      </div>
      {worldbook.keys.length > 0 ? (
        <div className="c-pub-chip-row">
          {worldbook.keys.map((keyword) => (
            <span className="c-pub-chip" key={keyword}>{keyword}</span>
          ))}
        </div>
      ) : null}
      {galleryImages.length > 0 ? (
        <ReleaseImageGallery images={galleryImages} />
      ) : null}
      {worldbook.content.length > 0 ? (
        <SafeMarkdown
          className="c-pub-entry-detail__content"
          source={worldbook.content}
          allowedImageUrls={allowedImageUrls}
        />
      ) : null}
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
        {worldbook.extensions.useProbability ? (
          <div className="c-facts__row">
            <dt>触发概率</dt>
            <dd>{worldbook.extensions.probability}%</dd>
          </div>
        ) : null}
      </EntryDetailSettings>
    </>
  );
}

function RegexEntryDetail({
  regex,
  entryId,
}: Readonly<{ regex: RegexEntry; entryId: string }>) {
  return (
    <>
      <div className="c-pub-entry-detail__head">
        <h3 className="c-pub-entry-detail__title">{regex.scriptName}</h3>
        <div className="c-pub-entry-detail__badges">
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
      </div>
      <div className="c-pub-entry-detail__field">
        <h4>查找正则</h4>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h4>替换为</h4>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <EntryDetailSettings entryId={entryId}>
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
    </>
  );
}

export interface ConsumerReleaseEntryDetailViewProps {
  detail: ConsumerReleaseEntryDetailPageV1;
  detailOffsetCount: number;
  pending: boolean;
  onPrevious(): void;
  onNext(): void;
}

/**
 * 条目详情的结构化展示:完整单页条目解析为字段化视图;
 * 超长分页条目或不符合当前结构契约的内容回退为分页原文。
 */
export function ConsumerReleaseEntryDetailView({
  detail,
  detailOffsetCount,
  pending,
  onNext,
  onPrevious,
}: ConsumerReleaseEntryDetailViewProps) {
  const parsed = parseEntryDetail(detail);
  if (parsed === null) {
    return (
      <ConsumerReleaseTextFragment
        caption={`条目原文，${formatBytes(detail.page.totalByteLength)}`}
        nextOffset={detail.page.nextOffset}
        pending={pending}
        previousAvailable={detailOffsetCount > 1}
        source={detail.page.source}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    );
  }
  return (
    <div className="c-pub-entry-detail">
      {parsed.kind === 'regex'
        ? <RegexEntryDetail regex={parsed.regex} entryId={detail.entryId} />
        : (
          <WorldbookEntryDetail
            allowedImageUrls={detail.allowedImageUrls}
            entity={parsed.entity}
            entryId={detail.entryId}
          />
        )}
    </div>
  );
}
