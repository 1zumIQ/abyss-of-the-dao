import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewSubmissionDetailTransportV1,
  ReviewSubmissionSectionQueryV1,
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import { ReviewNavigationLink } from '../review-navigation-link';
import { reviewSubmissionPagePath } from '../routes';

export interface SubmissionContentProps {
  submissionId: string;
  summary: ReviewSubmissionDetailTransportV1['contentSummary'];
  section?: ReviewSubmissionSectionTransportV1 | null;
}

const entryLabels = {
  worldbook: '世界书',
  character: '角色',
  regex: '正则脚本',
} as const;

function Pagination({
  submissionId,
  section,
}: Readonly<{
  submissionId: string;
  section: Extract<
    ReviewSubmissionSectionTransportV1,
    { nextOffset: number | null }
  >;
}>) {
  return section.nextOffset === null ? null : (
    <div className="c-review-pagination">
      <ReviewNavigationLink
        className="c-button c-button--outline"
        href={reviewSubmissionPagePath(submissionId, {
          kind: section.kind,
          offset: section.nextOffset,
        })}
      >
        下一页
      </ReviewNavigationLink>
    </div>
  );
}

function SelectedSection({
  submissionId,
  section,
}: Readonly<{
  submissionId: string;
  section: ReviewSubmissionSectionTransportV1;
}>) {
  switch (section.kind) {
    case 'package':
      return (
        <dl className="c-facts" id="review-package">
          <div className="c-facts__row">
            <dt>显示名称</dt>
            <dd>{section.package.displayName}</dd>
          </div>
          <div className="c-facts__row" id="review-version">
            <dt>版本</dt>
            <dd><code className="c-mono">{section.package.version}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>包 ID</dt>
            <dd><code className="c-mono">{section.package.id}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>摘要</dt>
            <dd>{section.summary}</dd>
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
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'entries':
      return (
        <>
          <ul className="c-review-list">
            {section.items.map((entry) => (
              <li
                className="c-review-list__row"
                id={`review-entry-${entry.entryId}`}
                key={entry.entryId}
              >
                <Badge variant="outline">{entryLabels[entry.type]}</Badge>
                <ReviewNavigationLink href={reviewSubmissionPagePath(submissionId, {
                  kind: 'entry',
                  entryId: entry.entryId,
                })}>
                  <code className="c-mono">{entry.entryId}</code>
                </ReviewNavigationLink>
              </li>
            ))}
          </ul>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'entry':
      return (
        <article className="c-review-card" id={`review-entry-${section.entryId}`}>
          <header className="c-review-card__head">
            <strong>{entryLabels[section.type]}</strong>
            <code className="c-mono">{section.entryId}</code>
          </header>
          <p className="c-review-note">仅显示结构化文本,不运行正则、MVU 或 HTML。</p>
          <pre className="c-review-source"><code>{section.preview}</code></pre>
          {section.truncated ? (
            <p className="c-review-note">JSON 预览已按 UTF-8 字节上限截断。</p>
          ) : null}
          <div>
            <a
              href={`/workshop/api/review/submissions/${submissionId}/entries/${section.entryId}`}
              rel="noopener"
              target="_blank"
            >
              打开完整条目 JSON({section.sourceByteLength} bytes)
            </a>
          </div>
        </article>
      );
    case 'readme':
      return (
        <article className="c-review-card" id="review-file-README.md">
          <header className="c-review-card__head">
            <strong>README.md</strong>
            <Badge variant="outline">{section.sourceByteLength} bytes</Badge>
          </header>
          {section.preview === null ? (
            <p className="c-review-empty">作者没有提供 README。</p>
          ) : (
            <>
              {section.preview === '' ? (
                <p className="c-review-empty">首个 Markdown 块超过预览上限,请打开原文检查。</p>
              ) : <pre className="c-review-source"><code>{section.preview}</code></pre>}
              {section.truncated ? (
                <p className="c-review-note">预览已在 Markdown 块边界截断。</p>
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
                <ReviewNavigationLink href={reviewSubmissionPagePath(submissionId, { kind: 'style', path })}>
                  <code className="c-mono">{path}</code>
                </ReviewNavigationLink>
              </li>
            ))}
          </ul>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'style':
      return (
        <article className="c-review-card" id={`review-file-${section.path}`}>
          <header className="c-review-card__head">
            <code className="c-mono">{section.path}</code>
            <Badge variant="destructive">不执行 CSS</Badge>
          </header>
          <pre className="c-review-source"><code>{section.preview}</code></pre>
          {section.truncated ? (
            <p className="c-review-note">CSS 预览已按 UTF-8 字节上限截断。</p>
          ) : null}
          <div>
            <a
              href={`/workshop/api/review/submissions/${submissionId}/styles/${section.path}`}
              rel="noopener"
              target="_blank"
            >
              打开完整样式原文({section.sourceByteLength} bytes)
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
                <code className="c-mono c-faint">{asset.path}</code>
              </li>
            ))}
          </ul>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'validation':
    case 'feedback':
      return null;
  }
}

export function SubmissionContent({
  submissionId,
  summary,
  section = null,
}: SubmissionContentProps) {
  const chips: readonly Readonly<{
    label: string;
    query: ReviewSubmissionSectionQueryV1;
  }>[] = [
    { label: '包信息', query: { kind: 'package' } },
    { label: '依赖与冲突', query: { kind: 'relations', offset: 0 } },
    { label: '条目', query: { kind: 'entries', offset: 0 } },
    ...(summary.hasReadme
      ? [{ label: 'README', query: { kind: 'readme' } as const }]
      : []),
    ...(summary.styleCount > 0
      ? [{ label: '样式', query: { kind: 'styles', offset: 0 } as const }]
      : []),
    ...(summary.assetCount > 0
      ? [{ label: '图片', query: { kind: 'assets', offset: 0 } as const }]
      : []),
  ];
  const activeKind = section?.kind === 'entry'
    ? 'entries'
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
        <h2 className="c-panel__title" id="review-content-title">提交内容(只读)</h2>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">依赖</dt>
            <dd className="c-stat__value">{summary.dependencyCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">冲突</dt>
            <dd className="c-stat__value">{summary.conflictCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">条目</dt>
            <dd className="c-stat__value">{summary.entryCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">样式</dt>
            <dd className="c-stat__value">{summary.styleCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">图片</dt>
            <dd className="c-stat__value">{summary.assetCount}</dd>
          </div>
        </dl>

        <nav className="c-review-filters" aria-label="提交内容区段">
          {chips.map((chip) => (
            <ReviewNavigationLink
              aria-current={activeKind === chip.query.kind ? 'page' : undefined}
              className="c-review-chip"
              href={reviewSubmissionPagePath(submissionId, chip.query)}
              key={chip.query.kind}
            >
              {chip.label}
            </ReviewNavigationLink>
          ))}
          {section !== null ? (
            <ReviewNavigationLink
              className="c-review-chip"
              href={reviewSubmissionPagePath(submissionId, null)}
            >
              收起区段
            </ReviewNavigationLink>
          ) : null}
        </nav>

        {section && section.kind !== 'validation' && section.kind !== 'feedback' ? (
          <div className="c-review-subsection">
            <SelectedSection section={section} submissionId={submissionId} />
          </div>
        ) : (
          <p className="c-review-note">
            首屏不加载正文;选择上面的区段后,才会从服务端读取对应内容。
          </p>
        )}
      </div>
    </section>
  );
}
