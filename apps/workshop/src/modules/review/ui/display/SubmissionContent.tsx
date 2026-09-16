'use client';

import { ReviewBadge as Badge } from './ReviewBadge';
import { reviewEntryTypeLabels } from './ReviewEntryView';
import { ReviewIdentifier } from './ReviewIdentifier';
import { StructuredData } from './StructuredData';

import type { ReactNode } from 'react';

import type {
  ReviewSubmissionDetailTransportV2,
  ReviewSubmissionSectionQueryV2,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';
import { SafeReadme } from '@/modules/registry/ui';
import { workshopPackageTagLabel } from '@/modules/content/domain/package-tags';
import {
  ReviewSectionLink,
  type ReviewSectionSelect,
} from '../review-section-link';

export interface SubmissionContentProps {
  submissionId: string;
  summary: ReviewSubmissionDetailTransportV2['contentSummary'];
  section?: ReviewSubmissionSectionTransportV2 | null;
  locatorOptions?: ReviewSubmissionDetailTransportV2['locatorOptions'];
  onSelectSection: ReviewSectionSelect;
  renderEntry: (
    section: Extract<ReviewSubmissionSectionTransportV2, { kind: 'entry' }>,
  ) => ReactNode;
}

function Pagination({
  onSelectSection,
  submissionId,
  section,
}: Readonly<{
  onSelectSection: ReviewSectionSelect;
  submissionId: string;
  section: Extract<
    ReviewSubmissionSectionTransportV2,
    { nextOffset: number | null }
  >;
}>) {
  return section.nextOffset === null ? null : (
    <div className="c-review-pagination">
      <ReviewSectionLink
        className="c-button c-button--outline"
        onSelectSection={onSelectSection}
        query={{ kind: section.kind, offset: section.nextOffset }}
        submissionId={submissionId}
      >
        下一页
      </ReviewSectionLink>
    </div>
  );
}

function SelectedSection({
  locatorOptions,
  onSelectSection,
  renderEntry,
  submissionId,
  section,
}: Readonly<{
  locatorOptions?: ReviewSubmissionDetailTransportV2['locatorOptions'];
  onSelectSection: ReviewSectionSelect;
  renderEntry: SubmissionContentProps['renderEntry'];
  submissionId: string;
  section: ReviewSubmissionSectionTransportV2;
}>) {
  switch (section.kind) {
    case 'opening-presets':
      return (
        <div className="c-review-subsection">
          <h3>开局预设</h3>
          {section.items.length === 0 ? <p className="c-review-empty">本次提交没有开局预设。</p> : (
            <ul className="c-review-list">
              {section.items.map((preset) => (
                <li className="c-review-list__row" key={preset.entryId}>
                  <ReviewSectionLink onSelectSection={onSelectSection} submissionId={submissionId} query={{ kind: 'opening-preset', entryId: preset.entryId }}>
                    {preset.displayName}
                  </ReviewSectionLink>
                  <Badge variant="outline">{preset.scope === 'complete' ? '完整开局' : '局部组合'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    case 'opening-preset':
      return (
        <article className="c-review-card" id={`review-opening-${section.entryId}`}>
          <header className="c-review-card__head">
            <h3>{section.preset.displayName}</h3>
            <Badge variant="outline">{section.preset.scope === 'complete' ? '完整开局' : '局部组合'}</Badge>
          </header>
          {section.preset.scope === 'complete' ? <p>模式：{({ simple: '简单', normal: '普通', hard: '困难' })[section.preset.values.mode]}</p> : null}
          <p className="c-review-note">以下为本次提交的完整预设字段，包含人物、修行与开场设置。</p>
          <StructuredData value={section.preset.values} label={`${section.preset.displayName}完整预设正文`} />
        </article>
      );
    case 'package':
      return (
        <dl className="c-facts" id="review-package">
          <div className="c-facts__row">
            <dt>作品名称</dt>
            <dd>{section.package.displayName}</dd>
          </div>
          <div className="c-facts__row" id="review-version">
            <dt>版本</dt>
            <dd><code className="c-mono">{section.package.version}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>作品编号</dt>
            <dd><ReviewIdentifier value={section.package.id} /></dd>
          </div>
          <div className="c-facts__row">
            <dt>摘要</dt>
            <dd>{section.summary}</dd>
          </div>
          <div className="c-facts__row">
            <dt>主题标签</dt>
            <dd>{section.tags.length === 0
              ? '未设置'
              : section.tags.map(workshopPackageTagLabel).join('、')}</dd>
          </div>
        </dl>
      );
    case 'relations':
      return (
        <>
          <ul className="c-review-list">
            {section.items.map(({ relation, targetId, range }) => (
              <li
                className="c-review-list__row"
                id={`review-relation-${relation}-${targetId}`}
                key={`${relation}:${targetId}`}
              >
                <Badge variant={relation === 'dependency' ? 'secondary' : 'destructive'}>
                  {relation === 'dependency' ? '依赖' : '冲突'}
                </Badge>
                <code className="c-mono">{targetId}</code>
                <code className="c-mono c-faint">{range}</code>
              </li>
            ))}
          </ul>
          <Pagination
            onSelectSection={onSelectSection}
            section={section}
            submissionId={submissionId}
          />
        </>
      );
    case 'entries': {
      const entryGroups = (['worldbook', 'character', 'regex'] as const)
        .map((type) => ({
          type,
          label: reviewEntryTypeLabels[type],
          items: section.items.filter((entry) => entry.type === type),
        }))
        .filter((group) => group.items.length > 0);

      return (
        <div className="c-pub-entries-section l-stack">
          {entryGroups.map((group) => (
            <section
              aria-labelledby={`review-entries-${group.type}-title`}
              className="c-pub-entry-group"
              key={group.type}
            >
              <div className="c-pub-entry-group__head">
                <h3 id={`review-entries-${group.type}-title`}>{group.label}</h3>
                <span className="c-pub-entry-group__count">{group.items.length} 项</span>
              </div>
              <ul className="c-review-list c-pub-entry-list">
                {group.items.map((entry) => (
                  <li
                    className="c-review-list__row c-pub-entry"
                    id={`review-entry-${entry.entryId}`}
                    key={entry.entryId}
                  >
                    <Badge variant="outline">{reviewEntryTypeLabels[entry.type]}</Badge>
                    {entry.enabled ? null : <Badge variant="secondary">停用</Badge>}
                    {entry.recursionWarning ? (
                      <Badge variant="destructive">开启递归激活</Badge>
                    ) : entry.excludeRecursion !== null ? (
                      <Badge variant="outline">递归已禁用</Badge>
                    ) : null}
                    <ReviewSectionLink
                      className="c-review-entry-link"
                      onSelectSection={onSelectSection}
                      query={{ kind: 'entry', entryId: entry.entryId }}
                      submissionId={submissionId}
                    >
                      <strong>{entry.label}</strong>
                      <code className="c-mono c-faint">{entry.entryId}</code>
                    </ReviewSectionLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <Pagination
            onSelectSection={onSelectSection}
            section={section}
            submissionId={submissionId}
          />
        </div>
      );
    }
    case 'entry': {
      const entries = locatorOptions?.entries ?? [];
      const currentIndex = entries.findIndex((item) => item.id === section.entryId);
      const prevEntry = currentIndex > 0 ? entries[currentIndex - 1] : null;
      const nextEntry = currentIndex >= 0 && currentIndex < entries.length - 1 ? entries[currentIndex + 1] : null;

      return (
        <div className="l-stack">
          <nav aria-label="条目顺序切换" className="c-review-entry-pager">
            <ReviewSectionLink
              className="c-button c-button--ghost c-button--sm"
              onSelectSection={onSelectSection}
              query={{ kind: 'entries', offset: 0 }}
              submissionId={submissionId}
            >
              ← 返回条目清单
            </ReviewSectionLink>
            <div className="c-review-entry-pager__nav">
              {prevEntry ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'entry', entryId: prevEntry.id }}
                  submissionId={submissionId}
                >
                  ← 上一项（{prevEntry.label}）
                </ReviewSectionLink>
              ) : null}
              {entries.length > 0 && currentIndex >= 0 ? (
                <span className="c-review-entry-pager__indicator">
                  第 {currentIndex + 1} / {entries.length} 项
                </span>
              ) : null}
              {nextEntry ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'entry', entryId: nextEntry.id }}
                  submissionId={submissionId}
                >
                  下一项（{nextEntry.label}）→
                </ReviewSectionLink>
              ) : null}
            </div>
          </nav>
          {renderEntry(section)}
        </div>
      );
    }
    case 'readme':
      return (
        <article className="c-review-card" id="review-file-README.md">
          <header className="c-review-card__head">
            <strong>README.md</strong>
            <Badge variant="outline">{section.sourceByteLength} 字节</Badge>
          </header>
          {section.preview === null ? (
            <p className="c-review-empty">作者没有提供 README。</p>
          ) : (
            <>
              {section.preview === '' ? (
                <p className="c-review-empty">内容较长，暂时无法预览，请打开完整原文查看。</p>
              ) : (
                <div className="c-pub-readme">
                  <SafeReadme allowedImageUrls={[]} source={section.preview} />
                </div>
              )}
              {section.truncated ? (
                <p className="c-review-note">这里只显示部分内容，请打开完整原文查看。</p>
              ) : null}
              <div>
                <a
                  href={`/workshop/api/review/submissions/${submissionId}/readme`}
                  rel="noopener"
                  target="_blank"
                >
                  打开完整 README 原文
                </a>
              </div>
            </>
          )}
        </article>
      );
    case 'styles':
      return (
        <>
          <ul className="c-review-list">
            {section.items.map(({ path }) => (
              <li className="c-review-list__row" id={`review-file-${path}`} key={path}>
                <ReviewSectionLink
                  onSelectSection={onSelectSection}
                  query={{ kind: 'style', path }}
                  submissionId={submissionId}
                >
                  <code className="c-mono">{path}</code>
                </ReviewSectionLink>
              </li>
            ))}
          </ul>
          <Pagination
            onSelectSection={onSelectSection}
            section={section}
            submissionId={submissionId}
          />
        </>
      );
    case 'style':
      return (
        <article className="c-review-card" id={`review-file-${section.path}`}>
          <header className="c-review-card__head">
            <code className="c-mono">{section.path}</code>
            <Badge variant="outline">样式原文</Badge>
          </header>
          <pre className="c-review-source"><code>{section.preview}</code></pre>
          {section.truncated ? (
            <p className="c-review-note">这里只显示部分样式，请打开完整原文查看。</p>
          ) : null}
          <div>
            <a
              href={`/workshop/api/review/submissions/${submissionId}/styles/${section.path}`}
              rel="noopener"
              target="_blank"
            >
              打开完整样式原文（{section.sourceByteLength} 字节）
            </a>
          </div>
        </article>
      );
    case 'assets':
      return (
        <>
          <ul className="c-review-list">
            {section.items.map(({ assetId, asset }) => (
              <li
                className="c-review-list__row"
                id={`review-asset-${assetId}`}
                key={assetId}
              >
                <a
                  className="c-review-asset-link"
                  href={`/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`}
                  rel="noopener"
                  target="_blank"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                  <img
                    alt={asset.label}
                    className="c-review-asset__thumb"
                    height={asset.preview.height}
                    loading="lazy"
                    src={`/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`}
                    width={asset.preview.width}
                  />
                  <span>{asset.label}</span>
                </a>
                <code className="c-mono c-faint">{asset.path}</code>
              </li>
            ))}
          </ul>
          <Pagination
            onSelectSection={onSelectSection}
            section={section}
            submissionId={submissionId}
          />
        </>
      );
    case 'validation':
    case 'feedback':
      return null;
  }
}

export function SubmissionContent({
  locatorOptions,
  onSelectSection,
  renderEntry,
  submissionId,
  summary,
  section = null,
}: SubmissionContentProps) {
  const chips: readonly Readonly<{
    label: string;
    query: ReviewSubmissionSectionQueryV2;
    count?: number;
  }>[] = [
    { label: '作品信息', query: { kind: 'package' } },
    {
      label: '依赖与冲突',
      query: { kind: 'relations', offset: 0 },
      count: summary.dependencyCount + summary.conflictCount,
    },
    { label: '条目', query: { kind: 'entries', offset: 0 }, count: summary.entryCount },
    ...(summary.openingPresetCount > 0 ? [{ label: '开局预设', query: { kind: 'opening-presets', offset: 0 } as const, count: summary.openingPresetCount }] : []),
    ...(summary.hasReadme
      ? [{ label: 'README', query: { kind: 'readme' } as const }]
      : []),
    ...(summary.styleCount > 0
      ? [{
        label: '样式',
        query: { kind: 'styles', offset: 0 } as const,
        count: summary.styleCount,
      }]
      : []),
    ...(summary.assetCount > 0
      ? [{
        label: '图片',
        query: { kind: 'assets', offset: 0 } as const,
        count: summary.assetCount,
      }]
      : []),
  ];
  const activeKind = section?.kind === 'entry'
    ? 'entries'
    : section?.kind === 'opening-preset'
      ? 'opening-presets'
    : section?.kind === 'style'
      ? 'styles'
      : (section?.kind ?? null);

  return (
    <section
      aria-labelledby="review-content-title"
      className="c-panel c-review-section"
      id="review-section-content"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-content-title">本次提交内容</h2>
      </div>

      <div className="c-panel__body c-review-section__body">
        <nav className="c-review-filters" aria-label="本次提交内容区段">
          {chips.map((chip) => (
            <ReviewSectionLink
              aria-current={activeKind === chip.query.kind ? 'page' : undefined}
              className="c-review-chip"
              key={chip.query.kind}
              onSelectSection={onSelectSection}
              query={chip.query}
              submissionId={submissionId}
            >
              {chip.label}
              {chip.count === undefined ? null : (
                <span className="c-review-chip__count">{chip.count}</span>
              )}
            </ReviewSectionLink>
          ))}
          {section !== null ? (
            <ReviewSectionLink
              className="c-review-chip"
              onSelectSection={onSelectSection}
              query={null}
              submissionId={submissionId}
            >
              收起
            </ReviewSectionLink>
          ) : null}
        </nav>

        {section && section.kind !== 'validation' && section.kind !== 'feedback' ? (
          <div className="c-review-subsection">
            <SelectedSection
              locatorOptions={locatorOptions}
              onSelectSection={onSelectSection}
              renderEntry={renderEntry}
              section={section}
              submissionId={submissionId}
            />
          </div>
        ) : (
          <div className="c-review-empty-welcome l-stack">
            <p className="c-review-note">
              选择上方区段查看对应内容。
            </p>
            <div className="c-pub-hero__badges">
              {summary.entryCount > 0 ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'entries', offset: 0 }}
                  submissionId={submissionId}
                >
                  查看全部条目 ({summary.entryCount})
                </ReviewSectionLink>
              ) : null}
              {summary.hasReadme ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'readme' }}
                  submissionId={submissionId}
                >
                  查看 README
                </ReviewSectionLink>
              ) : null}
              {summary.assetCount > 0 ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'assets', offset: 0 }}
                  submissionId={submissionId}
                >
                  查看图片资源 ({summary.assetCount})
                </ReviewSectionLink>
              ) : null}
              {summary.openingPresetCount > 0 ? (
                <ReviewSectionLink
                  className="c-button c-button--outline c-button--sm"
                  onSelectSection={onSelectSection}
                  query={{ kind: 'opening-presets', offset: 0 }}
                  submissionId={submissionId}
                >
                  查看开局预设 ({summary.openingPresetCount})
                </ReviewSectionLink>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
