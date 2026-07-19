import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewSubmissionDetailTransportV1,
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';

import styles from './display.module.css';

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

function baseHref(submissionId: string): string {
  return `/workshop/review/submissions/${submissionId}`;
}

function sectionHref(
  submissionId: string,
  section: string,
  parameters: Readonly<Record<string, string | number>> = {},
): string {
  const search = new URLSearchParams({ section });
  for (const [key, value] of Object.entries(parameters)) search.set(key, String(value));
  return `${baseHref(submissionId)}?${search.toString()}`;
}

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
    <a href={sectionHref(submissionId, section.kind, { offset: section.nextOffset })}>
      下一页
    </a>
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
        <dl className={styles.factGrid}>
          <div><dt>显示名称</dt><dd>{section.package.displayName}</dd></div>
          <div><dt>版本</dt><dd><code>{section.package.version}</code></dd></div>
          <div><dt>包 ID</dt><dd><code>{section.package.id}</code></dd></div>
          <div><dt>摘要</dt><dd>{section.summary}</dd></div>
        </dl>
      );
    case 'relations':
      return (
        <>
          <dl className={styles.relationList}>
            {section.items.map(({ relation, targetId, range }) => (
              <div key={`${relation}:${targetId}`}>
                <dt>
                  <Badge variant={relation === 'dependency' ? 'secondary' : 'destructive'}>
                    {relation === 'dependency' ? '依赖' : '冲突'}
                  </Badge>{' '}
                  <code>{targetId}</code>
                </dt>
                <dd><code>{range}</code></dd>
              </div>
            ))}
          </dl>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'entries':
      return (
        <>
          <ul className={styles.simpleList}>
            {section.items.map((entry) => (
              <li key={entry.entryId}>
                <Badge variant="outline">{entryLabels[entry.type]}</Badge>
                <a href={sectionHref(submissionId, 'entry', { entryId: entry.entryId })}>
                  <code>{entry.entryId}</code>
                </a>
              </li>
            ))}
          </ul>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'entry':
      return (
        <article className={styles.dataCard}>
          <header>
            <strong>{entryLabels[section.type]}</strong>
            <code>{section.entryId}</code>
          </header>
          <p className={styles.securityNote}>仅显示结构化文本，不运行正则、MVU 或 HTML。</p>
          <pre className={styles.sourceText}><code>{section.preview}</code></pre>
          {section.truncated ? (
            <p className={styles.securityNote}>JSON 预览已按 UTF-8 字节上限截断。</p>
          ) : null}
          <a
            href={`/workshop/api/review/submissions/${submissionId}/entries/${section.entryId}`}
            rel="noopener"
            target="_blank"
          >
            打开完整条目 JSON（{section.sourceByteLength} bytes）
          </a>
        </article>
      );
    case 'readme':
      return (
        <article className={styles.dataCard}>
          <header>
            <strong>README.md</strong>
            <Badge variant="outline">{section.sourceByteLength} bytes</Badge>
          </header>
          {section.preview === null ? (
            <p className={styles.empty}>作者没有提供 README。</p>
          ) : (
            <>
              {section.preview === '' ? (
                <p className={styles.empty}>首个 Markdown 块超过预览上限，请打开原文检查。</p>
              ) : <pre className={styles.sourceText}><code>{section.preview}</code></pre>}
              {section.truncated ? (
                <p className={styles.securityNote}>预览已在 Markdown 块边界截断。</p>
              ) : null}
              <a
                href={`/workshop/api/review/submissions/${submissionId}/readme`}
                rel="noopener"
                target="_blank"
              >
                打开完整 README 原文
              </a>
            </>
          )}
        </article>
      );
    case 'styles':
      return (
        <>
          <ul className={styles.simpleList}>
            {section.items.map(({ path }) => (
              <li key={path}>
                <a href={sectionHref(submissionId, 'style', { path })}><code>{path}</code></a>
              </li>
            ))}
          </ul>
          <Pagination section={section} submissionId={submissionId} />
        </>
      );
    case 'style':
      return (
        <article className={styles.dataCard}>
          <header><code>{section.path}</code><Badge variant="destructive">不执行 CSS</Badge></header>
          <pre className={styles.sourceText}><code>{section.preview}</code></pre>
          {section.truncated ? (
            <p className={styles.securityNote}>CSS 预览已按 UTF-8 字节上限截断。</p>
          ) : null}
          <a
            href={`/workshop/api/review/submissions/${submissionId}/styles/${section.path}`}
            rel="noopener"
            target="_blank"
          >
            打开完整样式原文（{section.sourceByteLength} bytes）
          </a>
        </article>
      );
    case 'assets':
      return (
        <>
          <ul className={styles.simpleList}>
            {section.items.map(({ assetId, asset }) => (
              <li key={assetId}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                <img
                  alt={asset.label}
                  height={asset.preview.height}
                  loading="lazy"
                  src={`/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`}
                  width={asset.preview.width}
                />
                <span>{asset.label}</span>
                <code>{asset.path}</code>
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
  return (
    <section className={styles.section} aria-labelledby="review-content-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Frozen content</p>
          <h2 id="review-content-title">提交内容</h2>
        </div>
        <Badge variant="outline">按区段读取</Badge>
      </div>

      <dl className={styles.metricGrid}>
        <div><dt>依赖</dt><dd>{summary.dependencyCount}</dd></div>
        <div><dt>冲突</dt><dd>{summary.conflictCount}</dd></div>
        <div><dt>条目</dt><dd>{summary.entryCount}</dd></div>
        <div><dt>样式</dt><dd>{summary.styleCount}</dd></div>
        <div><dt>图片</dt><dd>{summary.assetCount}</dd></div>
      </dl>

      <nav className={styles.badgeRow} aria-label="提交内容区段">
        <a href={sectionHref(submissionId, 'package')}>包信息</a>
        <a href={sectionHref(submissionId, 'relations')}>依赖与冲突</a>
        <a href={sectionHref(submissionId, 'entries')}>条目</a>
        {summary.hasReadme ? <a href={sectionHref(submissionId, 'readme')}>README</a> : null}
        {summary.styleCount > 0 ? <a href={sectionHref(submissionId, 'styles')}>样式</a> : null}
        {summary.assetCount > 0 ? <a href={sectionHref(submissionId, 'assets')}>图片</a> : null}
        {section !== null ? <a href={baseHref(submissionId)}>收起区段</a> : null}
      </nav>

      {section && section.kind !== 'validation' && section.kind !== 'feedback' ? (
        <div className={styles.subsection}>
          <SelectedSection section={section} submissionId={submissionId} />
        </div>
      ) : (
        <p className={styles.securityNote}>
          首屏不加载冻结正文；选择区段后，服务端只投影一个有界叶节点或一页元数据。
        </p>
      )}
    </section>
  );
}
