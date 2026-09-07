'use client';

import type { Route } from 'next';

import type { PackageIdentityV1 } from '@/modules/content/domain';
import { entryIdSchema } from '@/modules/content/domain';
import { ReviewNavigationLink } from '../review-navigation-link';
import { TextDiffScopeHint } from '../text-diff-scope-hint';

import { StructuredData } from './StructuredData';
import { ReviewBadge as Badge } from './ReviewBadge';
import { reviewSubmissionPagePath } from '@/modules/review/ui/routes';

export type EntryType = 'worldbook' | 'character' | 'regex';
export type AuthorVisibleScalar = string | number | boolean | null;
export type AuthorVisibleValueChange =
  | Readonly<{
      kind: 'added';
      pointer: string;
      after: AuthorVisibleScalar;
    }>
  | Readonly<{
      kind: 'removed';
      pointer: string;
      before: AuthorVisibleScalar;
    }>
  | Readonly<{
      kind: 'changed';
      pointer: string;
      before: AuthorVisibleScalar;
      after: AuthorVisibleScalar;
    }>;

export type AuthorVisibleEntryFieldChange =
  | Readonly<{
      kind: 'added';
      pointer: string;
      after?: AuthorVisibleScalar;
    }>
  | Readonly<{
      kind: 'removed';
      pointer: string;
      before?: AuthorVisibleScalar;
    }>
  | Readonly<{
      kind: 'changed';
      pointer: string;
      before?: AuthorVisibleScalar;
      after?: AuthorVisibleScalar;
    }>;

export type AuthorVisibleRelationChange = Readonly<{
  kind: 'added' | 'removed' | 'changed';
  relation: 'dependency' | 'conflict';
  targetId: string;
  beforeRange: string | null;
  afterRange: string | null;
}>;

export type AuthorVisibleEntryChange =
  | Readonly<{
      kind: 'added';
      entryId: string;
      afterType: EntryType;
      afterIndex: number;
    }>
  | Readonly<{
      kind: 'removed';
      entryId: string;
      beforeType: EntryType;
      beforeIndex: number;
    }>
  | Readonly<{
      kind: 'changed';
      entryId: string;
      beforeType: EntryType;
      afterType: EntryType;
      beforeIndex: number;
      afterIndex: number;
      moved: boolean;
      fieldChangeCount: number;
      fieldChanges: readonly AuthorVisibleEntryFieldChange[];
      fieldChangesTruncated: boolean;
    }>;

export type AuthorVisibleAsset = Readonly<{
  assetId: string;
  label: string;
  path: string;
}>;
export type AuthorVisibleAssetChange =
  | Readonly<{
      kind: 'added';
      assetId: string;
      after: AuthorVisibleAsset;
    }>
  | Readonly<{
      kind: 'removed';
      assetId: string;
      before: AuthorVisibleAsset;
    }>
  | Readonly<{
      kind: 'changed';
      assetId: string;
      before: AuthorVisibleAsset;
      after: AuthorVisibleAsset;
      pathChange: Readonly<{ before: string; after: string }> | null;
      contentChanged: boolean;
      metadataChangeCount: number;
      metadataChanges: readonly AuthorVisibleValueChange[];
      metadataChangesTruncated: boolean;
    }>;

export type AuthorVisibleTextChange = Readonly<{
  path: string;
  kind: 'added' | 'removed' | 'changed';
  beforeIndex: number | null;
  afterIndex: number | null;
  moved: boolean;
  contentChanged: boolean;
  beforeLineCount: number;
  afterLineCount: number;
  addedLineCount: number;
  removedLineCount: number;
  beforeByteLength: number;
  afterByteLength: number;
}>;

export type DiffSectionVisibility = Readonly<{
  totalCount: number;
  visibleCount: number;
  truncated: boolean;
}>;

export type ReviewDiffDisplayData = Readonly<{
  isInitialRelease: boolean;
  baselinePackage: PackageIdentityV1 | null;
  currentPackage: PackageIdentityV1;
  packageChanges: readonly AuthorVisibleValueChange[];
  relationChanges: readonly AuthorVisibleRelationChange[];
  entryChanges: readonly AuthorVisibleEntryChange[];
  assetChanges: readonly AuthorVisibleAssetChange[];
  readmeChange: AuthorVisibleTextChange | null;
  styleChanges: readonly AuthorVisibleTextChange[];
  summary: Readonly<{
    packageFieldChanges: number;
    relationChanges: number;
    entryChanges: number;
    assetChanges: number;
    textFileChanges: number;
  }>;
  sections: Readonly<{
    packageChanges: DiffSectionVisibility;
    relationChanges: DiffSectionVisibility;
    entryChanges: DiffSectionVisibility;
    entryFieldChanges: DiffSectionVisibility;
    valueChanges: DiffSectionVisibility;
    assetChanges: DiffSectionVisibility;
    styleChanges: DiffSectionVisibility;
  }>;
}>;

export interface ReviewDiffProps {
  diff: ReviewDiffDisplayData;
  submissionId: string;
}

const changeLabels = {
  added: '新增',
  removed: '移除',
  changed: '修改',
} as const;

function JsonChange({
  anchorId,
  change,
  relatedContent,
}: Readonly<{
  anchorId?: string;
  change: AuthorVisibleValueChange;
  relatedContent?: Route;
}>) {
  return (
    <li className="c-review-change" id={anchorId}>
      <div className="c-review-change__head">
        <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
          {changeLabels[change.kind]}
        </Badge>
        <code className="c-mono">{change.pointer || '/'}</code>
      </div>
      <div className="c-review-before-after">
        {'before' in change ? (
          <div>
            <span className="c-review-before-after__label">变更前</span>
            <StructuredData value={change.before} label={`${change.pointer} 变更前`} />
          </div>
        ) : null}
        {'after' in change ? (
          <div>
            <span className="c-review-before-after__label">变更后</span>
            <StructuredData value={change.after} label={`${change.pointer} 变更后`} />
          </div>
        ) : null}
      </div>
      {relatedContent ? (
        <ReviewNavigationLink href={relatedContent}>打开本次开局预设</ReviewNavigationLink>
      ) : anchorId ? (
        <a
          aria-label={`${change.pointer || '/'} 相关内容`}
          href={`#${anchorId}`}
        >
          打开相关内容
        </a>
      ) : null}
    </li>
  );
}

function stablePointerAnchor(pointer: string) {
  const token = Array.from(
    new TextEncoder().encode(pointer),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  return `review-diff-package-${token || 'root'}`;
}

function openingPresetChangeHref(submissionId: string, change: AuthorVisibleValueChange): Route | undefined {
  if (change.kind === 'removed' || !change.pointer.startsWith('/openingPresets/')) return undefined;
  const parsed = entryIdSchema.safeParse(change.pointer.split('/')[2]);
  return parsed.success ? reviewSubmissionPagePath(submissionId, { kind: 'opening-preset', entryId: parsed.data }) : undefined;
}

function EntryFieldChange({
  change,
}: Readonly<{ change: AuthorVisibleEntryFieldChange }>) {
  const hasBefore = 'before' in change && change.before !== undefined;
  const hasAfter = 'after' in change && change.after !== undefined;
  return (
    <li className="c-review-change">
      <div className="c-review-change__head">
        <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
          {changeLabels[change.kind]}
        </Badge>
        <code className="c-mono">{change.pointer || '/'}</code>
      </div>
      {hasBefore || hasAfter ? (
        <div className="c-review-before-after">
          {hasBefore ? (
            <div>
              <span className="c-review-before-after__label">变更前</span>
              <StructuredData
                label={`${change.pointer} 变更前`}
                value={change.before}
              />
            </div>
          ) : null}
          {hasAfter ? (
            <div>
              <span className="c-review-before-after__label">变更后</span>
              <StructuredData
                label={`${change.pointer} 变更后`}
                value={change.after}
              />
            </div>
          ) : null}
        </div>
      ) : (
        <p className="c-review-note">
          该字段是复杂结构或超过安全展示上限；请通过此条目的提交后正文核对。
        </p>
      )}
    </li>
  );
}

function renderTextDiff(change: AuthorVisibleTextChange) {
  return (
    <article className="c-review-card" key={change.path}>
      <header className="c-review-card__head">
        <div>
          <code className="c-mono">{change.path}</code>
          {change.moved ? <span className="c-review-card__meta">顺序已调整</span> : null}
        </div>
        <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
          {changeLabels[change.kind]}
        </Badge>
      </header>
      <dl className="c-stats">
        <div className="c-stat">
          <dt className="c-stat__label">新增行</dt>
          <dd className="c-stat__value">{change.addedLineCount}</dd>
        </div>
        <div className="c-stat">
          <dt className="c-stat__label">移除行</dt>
          <dd className="c-stat__value">{change.removedLineCount}</dd>
        </div>
        <div className="c-stat">
          <dt className="c-stat__label">变更前</dt>
          <dd className="c-stat__value">{change.beforeLineCount} 行</dd>
        </div>
        <div className="c-stat">
          <dt className="c-stat__label">变更后</dt>
          <dd className="c-stat__value">{change.afterLineCount} 行</dd>
        </div>
        <div className="c-stat">
          <dt className="c-stat__label">变更前内容大小</dt>
          <dd className="c-stat__value">{change.beforeByteLength} 字节</dd>
        </div>
        <div className="c-stat">
          <dt className="c-stat__label">变更后内容大小</dt>
          <dd className="c-stat__value">{change.afterByteLength} 字节</dd>
        </div>
      </dl>
      <p className="c-review-note">
        {change.contentChanged ? '正文已变化；' : '正文未变化；'}完整内容请在对应编辑分区核对。
      </p>
    </article>
  );
}

function visibleAssetMetadata(asset: AuthorVisibleAsset) {
  return {
    assetId: asset.assetId,
    label: asset.label,
    path: asset.path,
  };
}

function VisibilityNotice({
  section,
  subject,
}: Readonly<{ section: DiffSectionVisibility; subject: string }>) {
  return section.truncated ? (
    <p className="c-review-note">
      当前显示 {section.visibleCount} / {section.totalCount} 项{subject}；
      完整内容请进入对应单项分区核对。
    </p>
  ) : null;
}

function contentHref(
  submissionId: string,
  query: Parameters<typeof reviewSubmissionPagePath>[1],
  target: string,
): Route {
  return `${reviewSubmissionPagePath(submissionId, query)}#${target}` as Route;
}

export function ReviewDiff({ diff, submissionId }: ReviewDiffProps) {
  const textChanges = [
    ...(diff.readmeChange === null ? [] : [diff.readmeChange]),
    ...diff.styleChanges,
  ];
  const readmeCount = diff.readmeChange === null ? 0 : 1;
  const textVisibility = {
    totalCount: readmeCount + diff.sections.styleChanges.totalCount,
    visibleCount: readmeCount + diff.sections.styleChanges.visibleCount,
    truncated: diff.sections.styleChanges.truncated,
  };

  return (
    <section
      aria-labelledby="review-diff-title"
      className="c-panel c-review-section"
      id="review-section-diff"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-diff-title">版本差异</h2>
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? '首次发布' : '相对上一版本'}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">作品信息</dt>
            <dd className="c-stat__value">{diff.summary.packageFieldChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">依赖关系</dt>
            <dd className="c-stat__value">{diff.summary.relationChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">条目</dt>
            <dd className="c-stat__value">{diff.summary.entryChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">图片与文件信息</dt>
            <dd className="c-stat__value">{diff.summary.assetChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">文本文件</dt>
            <dd className="c-stat__value">{diff.summary.textFileChanges}</dd>
          </div>
        </dl>

        <div className="c-review-diff-identity">
          {diff.baselinePackage ? (
            <p>对比版本：<code className="c-mono">{diff.baselinePackage.id}@{diff.baselinePackage.version}</code></p>
          ) : <p>对比版本：无（首次发布）</p>}
          <p>当前版本：<code className="c-mono">{diff.currentPackage.id}@{diff.currentPackage.version}</code></p>
        </div>

        <hr className="c-review-separator" />

        <section className="c-review-subsection" aria-labelledby="diff-package-title">
          <div className="c-review-subsection__head">
            <h3 id="diff-package-title">具体字段变更</h3>
            <Badge variant="outline">
              {diff.sections.packageChanges.visibleCount} / {diff.sections.packageChanges.totalCount}
            </Badge>
          </div>
          {diff.packageChanges.length === 0 ? (
            <p className="c-review-empty">没有具体字段变更。</p>
          ) : (
            <ol className="c-review-changes">
              {diff.packageChanges.map((change) => (
                <JsonChange
                  anchorId={stablePointerAnchor(change.pointer)}
                  change={change}
                  relatedContent={openingPresetChangeHref(submissionId, change)}
                  key={`${change.kind}:${change.pointer}`}
                />
              ))}
            </ol>
          )}
          <VisibilityNotice section={diff.sections.packageChanges} subject="具体字段变更" />
        </section>

        <section className="c-review-subsection" aria-labelledby="diff-relations-title">
          <div className="c-review-subsection__head">
            <h3 id="diff-relations-title">依赖关系变更</h3>
            <Badge variant="outline">
              {diff.sections.relationChanges.visibleCount} / {diff.sections.relationChanges.totalCount}
            </Badge>
          </div>
          {diff.relationChanges.length === 0 ? (
            <p className="c-review-empty">没有依赖关系变更。</p>
          ) : (
            <ul className="c-review-list">
              {diff.relationChanges.map((change) => (
                <li
                  className="c-review-list__row"
                  id={`review-diff-relation-${change.relation}-${change.targetId}`}
                  key={`${change.relation}:${change.targetId}`}
                >
                  <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
                    {changeLabels[change.kind]}
                  </Badge>
                  <span>{change.relation === 'dependency' ? '依赖' : '冲突'}</span>
                  <code className="c-mono">{change.targetId}</code>
                  <code className="c-mono c-faint">{change.beforeRange ?? '∅'} → {change.afterRange ?? '∅'}</code>
                  <a
                    aria-label={`${change.targetId} 关系的相关内容`}
                    href={`#review-diff-relation-${change.relation}-${change.targetId}`}
                  >
                    打开相关内容
                  </a>
                </li>
              ))}
            </ul>
          )}
          <VisibilityNotice section={diff.sections.relationChanges} subject="依赖关系变更" />
        </section>

        <section className="c-review-subsection" aria-labelledby="diff-entries-title">
          <div className="c-review-subsection__head">
            <h3 id="diff-entries-title">条目变更</h3>
            <Badge variant="outline">
              {diff.sections.entryChanges.visibleCount} / {diff.sections.entryChanges.totalCount}
            </Badge>
          </div>
          <div className="c-review-subsection">
            {diff.entryChanges.map((change) => (
              <article
                className="c-review-card"
                id={`review-diff-entry-${change.entryId}`}
                key={change.entryId}
              >
                <header className="c-review-card__head">
                  <div>
                    <code className="c-mono">{change.entryId}</code>
                    {change.kind === 'changed' && change.moved ? (
                      <span className="c-review-card__meta">顺序已调整</span>
                    ) : null}
                  </div>
                  <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
                    {changeLabels[change.kind]}
                  </Badge>
                </header>
                {change.kind === 'added' ? (
                  <p className="c-review-note">
                    {change.afterType}；新增位置 {change.afterIndex}。正文请进入条目分区核对。
                  </p>
                ) : change.kind === 'removed' ? (
                  <p className="c-review-note">
                    {change.beforeType}；原位置 {change.beforeIndex}。正文请在对比版本中核对。
                  </p>
                ) : (
                  <>
                    <p className="c-review-note">
                      {change.beforeType} → {change.afterType}；位置 {change.beforeIndex} → {change.afterIndex}。
                    </p>
                    {change.fieldChanges.length > 0 ? (
                      <ol className="c-review-changes">
                        {change.fieldChanges.map((field, index) => (
                          <EntryFieldChange
                            change={field}
                            key={`${field.kind}:${field.pointer}:${index}`}
                          />
                        ))}
                      </ol>
                    ) : null}
                    {change.fieldChangesTruncated ? (
                      <p className="c-review-note">
                        当前显示 {change.fieldChanges.length} / {change.fieldChangeCount} 个具体字段。
                      </p>
                    ) : null}
                  </>
                )}
                <div>
                  <a
                    aria-label={`${change.entryId} 相关内容`}
                    href={`#review-diff-entry-${change.entryId}`}
                  >
                    打开相关内容
                  </a>
                  {change.kind === 'removed' ? null : (
                    <>
                      {' · '}
                      <ReviewNavigationLink
                        href={contentHref(
                          submissionId,
                          { kind: 'entry', entryId: change.entryId },
                          `review-entry-${change.entryId}`,
                        )}
                      >
                        打开本次提交内容
                      </ReviewNavigationLink>
                    </>
                  )}
                </div>
              </article>
            ))}
            {diff.entryChanges.length === 0 ? (
              <p className="c-review-empty">没有条目变更。</p>
            ) : null}
          </div>
          <VisibilityNotice section={diff.sections.entryChanges} subject="条目变更" />
          {diff.sections.entryFieldChanges.totalCount > 0 ? (
            <p className="c-review-note">
              具体字段当前显示 {diff.sections.entryFieldChanges.visibleCount} /
              {' '}{diff.sections.entryFieldChanges.totalCount} 项；
              {diff.sections.entryFieldChanges.truncated
                ? '其余路径请进入对应条目分区核对。'
                : '全部路径均已显示。'}
            </p>
          ) : null}
        </section>

        <section className="c-review-subsection" aria-labelledby="diff-assets-title">
          <div className="c-review-subsection__head">
            <h3 id="diff-assets-title">图片与文件信息变更</h3>
            <Badge variant="outline">
              {diff.sections.assetChanges.visibleCount} / {diff.sections.assetChanges.totalCount}
            </Badge>
          </div>
          <div className="c-review-subsection">
            {diff.assetChanges.map((change) => (
              <article
                className="c-review-card"
                id={`review-diff-asset-${change.assetId}`}
                key={change.assetId}
              >
                <header className="c-review-card__head">
                  <code className="c-mono">{change.assetId}</code>
                  <Badge variant={change.kind === 'removed' ? 'destructive' : 'outline'}>
                    {changeLabels[change.kind]}
                  </Badge>
                </header>
                {change.kind === 'added' ? (
                  <StructuredData
                    value={visibleAssetMetadata(change.after)}
                    label={`${change.assetId} 新增资源`}
                  />
                ) : change.kind === 'removed' ? (
                  <StructuredData
                    value={visibleAssetMetadata(change.before)}
                    label={`${change.assetId} 移除资源`}
                  />
                ) : (
                  <>
                    <div className="c-review-before-after">
                      <div>
                        <span className="c-review-before-after__label">变更前</span>
                        <StructuredData value={visibleAssetMetadata(change.before)} />
                      </div>
                      <div>
                        <span className="c-review-before-after__label">变更后</span>
                        <StructuredData value={visibleAssetMetadata(change.after)} />
                      </div>
                    </div>
                    {change.contentChanged ? (
                      <p className="c-review-note">图片内容已替换。</p>
                    ) : null}
                    {change.metadataChanges.length > 0 ? (
                      <ol className="c-review-changes">
                        {change.metadataChanges.map((metadataChange) => (
                          <JsonChange
                            change={metadataChange}
                            key={`${metadataChange.kind}:${metadataChange.pointer}`}
                          />
                        ))}
                      </ol>
                    ) : null}
                    {change.metadataChangesTruncated ? (
                      <p className="c-review-note">
                        图片与文件的具体字段当前显示 {change.metadataChanges.length} /
                        {' '}{change.metadataChangeCount} 项；其余字段请进入图片与文件分区核对。
                      </p>
                    ) : null}
                  </>
                )}
                <div>
                  <a
                    aria-label={`${change.assetId} 相关内容`}
                    href={`#review-diff-asset-${change.assetId}`}
                  >
                    打开相关内容
                  </a>
                </div>
              </article>
            ))}
            {diff.assetChanges.length === 0 ? (
              <p className="c-review-empty">没有图片与文件信息变更。</p>
            ) : null}
          </div>
          <VisibilityNotice section={diff.sections.assetChanges} subject="图片与文件信息变更" />
          {diff.sections.valueChanges.totalCount > 0 ? (
            <p className="c-review-note">
              作品信息与图片、文件的具体字段当前显示 {diff.sections.valueChanges.visibleCount} /
              {' '}{diff.sections.valueChanges.totalCount} 项；
              {diff.sections.valueChanges.truncated
                ? '其余值请进入对应单项分区核对。'
                : '全部值均已显示。'}
            </p>
          ) : null}
        </section>

        <section className="c-review-subsection" aria-labelledby="diff-text-title">
          <div className="c-review-subsection__head">
            <div className="c-review-subsection__title">
              <h3 id="diff-text-title">README 与样式差异</h3>
              <TextDiffScopeHint label="README 与样式差异" />
            </div>
            <Badge variant="outline">
              {textVisibility.visibleCount} / {textVisibility.totalCount}
            </Badge>
          </div>
          <div className="c-review-subsection">
            {textChanges.map((change) => (
              <div id={`review-diff-file-${change.path}`} key={change.path}>
                {renderTextDiff(change)}
                <div>
                  <a
                    aria-label={`${change.path} 相关内容`}
                    href={`#review-diff-file-${change.path}`}
                  >
                    打开相关内容
                  </a>
                  {change.kind === 'removed' ? null : (
                    <>
                      {' · '}
                      <ReviewNavigationLink
                        href={contentHref(
                          submissionId,
                          change.path === 'README.md'
                            ? { kind: 'readme' }
                            : { kind: 'style', path: change.path },
                          `review-file-${change.path}`,
                        )}
                      >
                        打开本次提交内容
                      </ReviewNavigationLink>
                    </>
                  )}
                </div>
              </div>
            ))}
            {textChanges.length === 0 ? (
              <p className="c-review-empty">没有文本变更。</p>
            ) : null}
          </div>
          <VisibilityNotice section={textVisibility} subject="文本文件变更" />
        </section>
      </div>
    </section>
  );
}
