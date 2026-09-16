'use client';

import {
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
  type RegexEntryV1,
  type WorldbookEntityV1,
} from '@/modules/content/domain';
import type {
  ReviewSubmissionEntryRawTransportV1,
} from '@/modules/review/domain';

import { formatStructuredValue } from './format';
import { ReviewBadge as Badge } from './ReviewBadge';

export interface ReviewEntryViewProps {
  submissionId: string;
  entry: ReviewSubmissionEntryRawTransportV1;
}

const entryTypeLabels = {
  worldbook: '世界书',
  character: '角色',
  regex: '正则脚本',
} as const;

export { entryTypeLabels as reviewEntryTypeLabels };

const worldbookPositionLabels = [
  '角色定义之前',
  '角色定义之后',
  '作者注释之前',
  '作者注释之后',
  '指定深度',
  '示例消息之前',
  '示例消息之后',
  '指定出口',
] as const;

const regexPlacementLabels: Readonly<
  Record<RegexEntryV1['placement'][number], string>
> = {
  1: '用户输入',
  2: 'AI 输出',
  3: '快捷指令',
  5: '世界书',
  6: '推理内容',
};

type ParsedEntryContent =
  | Readonly<{ kind: 'worldbook' | 'character'; entity: WorldbookEntityV1 }>
  | Readonly<{ kind: 'regex'; regex: RegexEntryV1 }>
  | null;

function parseEntryContent(
  entry: ReviewSubmissionEntryRawTransportV1,
): ParsedEntryContent {
  if (entry.type === 'regex') {
    const result = regexEntrySchemaV1.safeParse(entry.content);
    return result.success ? { kind: 'regex', regex: result.data } : null;
  }
  const result = worldbookEntitySchemaV1.safeParse(entry.content);
  return result.success ? { kind: entry.type, entity: result.data } : null;
}

function formatDepthRange(
  minDepth: RegexEntryV1['minDepth'],
  maxDepth: RegexEntryV1['maxDepth'],
): string {
  const min = minDepth === null || minDepth < 0 ? '不限' : String(minDepth);
  const max = maxDepth === null ? '不限' : String(maxDepth);
  return `${min} ~ ${max}`;
}

function KeywordRow({
  label,
  keywords,
}: Readonly<{ label: string; keywords: readonly string[] }>) {
  return (
    <div className="c-facts__row">
      <dt>{label}</dt>
      <dd>
        {keywords.length === 0 ? '无' : (
          <span className="c-review-entry-keys">
            {keywords.map((keyword) => (
              <span className="c-review-chip" key={keyword}>{keyword}</span>
            ))}
          </span>
        )}
      </dd>
    </div>
  );
}

function WorldbookEntryContent({
  entity,
  submissionId,
}: Readonly<{
  entity: WorldbookEntityV1;
  submissionId: string;
}>) {
  const { worldbook } = entity;
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{entity.displayName}</h3>
        <div className="c-review-section__badges">
          <Badge variant={worldbook.enabled ? 'secondary' : 'destructive'}>
            {worldbook.enabled ? '启用' : '停用'}
          </Badge>
          {worldbook.constant ? <Badge variant="outline">常驻</Badge> : null}
          {worldbook.selective ? <Badge variant="outline">选择性</Badge> : null}
          <Badge variant="outline">正则</Badge>
          {worldbook.extensions.exclude_recursion && worldbook.extensions.prevent_recursion ? (
            <Badge variant="outline">递归已禁用</Badge>
          ) : (
            <Badge variant="destructive">开启递归激活</Badge>
          )}
        </div>
      </div>

      <dl className="c-facts">
        <KeywordRow keywords={worldbook.keys} label="主关键词" />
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
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>正文</h3>
        </div>
        <pre className="c-review-source"><code>{worldbook.content}</code></pre>
      </div>

      {entity.images.length === 0 ? null : (
        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>图片</h3>
            <Badge variant="outline">{entity.images.length} 张</Badge>
          </div>
          <ul className="c-review-list">
            {entity.images.map((image) => (
              <li className="c-review-list__row" key={image.assetId}>
                <a
                  className="c-review-asset-link"
                  href={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
                  rel="noopener"
                  target="_blank"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                  <img
                    alt={image.theme}
                    className="c-review-asset__thumb"
                    loading="lazy"
                    src={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
                  />
                  <span>{image.theme}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function RegexEntryContent({
  regex,
}: Readonly<{ regex: RegexEntryV1 }>) {
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{regex.scriptName}</h3>
        <div className="c-review-section__badges">
          {regex.disabled
            ? <Badge variant="destructive">停用</Badge>
            : <Badge variant="secondary">启用</Badge>}
          {regex.runOnEdit ? <Badge variant="outline">编辑时运行</Badge> : null}
          {regex.markdownOnly ? <Badge variant="outline">仅 Markdown</Badge> : null}
          {regex.promptOnly ? <Badge variant="outline">仅提示词</Badge> : null}
        </div>
      </div>

      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>作用于</dt>
          <dd>
            {regex.placement.map((placement) => regexPlacementLabels[placement])
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>深度范围</dt>
          <dd>{formatDepthRange(regex.minDepth, regex.maxDepth)}</dd>
        </div>
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>查找正则</h3>
        </div>
        <pre className="c-review-source"><code>{regex.findRegex}</code></pre>
      </div>
      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>替换为</h3>
        </div>
        <pre className="c-review-source"><code>{regex.replaceString}</code></pre>
      </div>
    </>
  );
}

/**
 * Read-only structured preview of a submitted entry. Author text is only ever
 * rendered as escaped React text; content that does not match the known
 * schema falls back to a visible raw JSON view instead of a blank card.
 */
export function ReviewEntryView({ entry, submissionId }: ReviewEntryViewProps) {
  const parsed = parseEntryContent(entry);
  return (
    <>
      {parsed === null ? (
        <>
          <p className="c-review-note c-review-note--warning">
            条目内容不符合当前结构,仅显示原始 JSON。
          </p>
          <pre className="c-review-source">
            <code>{formatStructuredValue(entry.content)}</code>
          </pre>
        </>
      ) : (
        <>
          {parsed.kind === 'regex'
            ? <RegexEntryContent regex={parsed.regex} />
            : (
              <WorldbookEntryContent
                entity={parsed.entity}
                submissionId={submissionId}
              />
            )}
          <details className="c-review-details">
            <summary>原始 JSON</summary>
            <div className="c-review-details__body">
              <pre className="c-review-source">
                <code>{formatStructuredValue(entry.content)}</code>
              </pre>
            </div>
          </details>
        </>
      )}
      <div>
        <a
          href={`/workshop/api/review/submissions/${submissionId}/entries/${entry.entryId}`}
          rel="noopener"
          target="_blank"
        >
          打开完整条目 JSON
        </a>
      </div>
    </>
  );
}
