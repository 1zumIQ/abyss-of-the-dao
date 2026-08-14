'use client';

import {
  type KeyboardEvent,
  useRef,
  useState,
} from 'react';

import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';
import type {
  AuthorVisibleAssetChange,
  AuthorVisibleEntryChange,
  AuthorVisibleScalar,
  AuthorVisibleTextChange,
  AuthorVisibleValueChange,
  DiffSectionVisibility,
  ReviewDiffDisplayData,
} from '@/modules/review/ui/display/ReviewDiff';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';
import { resolveRovingFocusIndex } from '@/modules/shell/ui/roving-focus';

import './ReviewDiffCompact.css';

type ChangeKind = 'added' | 'removed' | 'changed';

const KIND_LABEL: Readonly<Record<ChangeKind, string>> = {
  added: '新增',
  removed: '移除',
  changed: '修改',
};

const KIND_GLYPH: Readonly<Record<ChangeKind, string>> = {
  added: '+',
  removed: '−',
  changed: '~',
};

function KindGlyph({ kind }: Readonly<{ kind: ChangeKind }>) {
  return (
    <span className="c-review-compact__glyph" data-kind={kind}>
      <span aria-hidden="true">{KIND_GLYPH[kind]}</span>
      <span className="sr-only">{KIND_LABEL[kind]}</span>
    </span>
  );
}

function formatScalar(value: AuthorVisibleScalar): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value).slice(1, -1);
  return String(value);
}

function ValueChangeRow({ change }: Readonly<{ change: AuthorVisibleValueChange }>) {
  return (
    <li className="c-review-compact__row c-review-compact__row--value">
      <KindGlyph kind={change.kind} />
      <code className="c-mono c-review-compact__pointer" title={change.pointer || '/'}>
        {change.pointer || '/'}
      </code>
      <span className="c-review-compact__values">
        {'before' in change ? (
          <code className="c-mono" title={formatScalar(change.before)}>
            {formatScalar(change.before)}
          </code>
        ) : null}
        {'before' in change && 'after' in change ? (
          <span aria-hidden="true" className="c-review-compact__arrow">→</span>
        ) : null}
        {'after' in change ? (
          <code className="c-mono" title={formatScalar(change.after)}>
            {formatScalar(change.after)}
          </code>
        ) : null}
      </span>
    </li>
  );
}

function RelationChangeRow({
  change,
}: Readonly<{ change: ReviewDiffDisplayData['relationChanges'][number] }>) {
  return (
    <li className="c-review-compact__row">
      <KindGlyph kind={change.kind} />
      <span className="c-review-compact__name">
        {change.relation === 'dependency' ? '依赖' : '冲突'}
      </span>
      <code className="c-mono c-review-compact__pointer" title={change.targetId}>
        {change.targetId}
      </code>
      <span className="c-review-compact__values">
        <code className="c-mono">{change.beforeRange ?? '∅'}</code>
        <span aria-hidden="true" className="c-review-compact__arrow">→</span>
        <code className="c-mono">{change.afterRange ?? '∅'}</code>
      </span>
    </li>
  );
}

function entryMeta(change: AuthorVisibleEntryChange): string {
  if (change.kind === 'added') return `${change.afterType} · 新位置 ${change.afterIndex}`;
  if (change.kind === 'removed') return `${change.beforeType} · 原位置 ${change.beforeIndex}`;
  const parts = [
    `${change.beforeType} → ${change.afterType}`,
    `位置 ${change.beforeIndex} → ${change.afterIndex}`,
  ];
  if (change.moved) parts.push('顺序已调整');
  if (change.fieldChangeCount > 0) parts.push(`${change.fieldChangeCount} 个字段`);
  return parts.join(' · ');
}

function EntryChangeRow({ change }: Readonly<{ change: AuthorVisibleEntryChange }>) {
  return (
    <li className="c-review-compact__row c-review-compact__row--block">
      <div className="c-review-compact__line">
        <KindGlyph kind={change.kind} />
        <code className="c-mono c-review-compact__pointer" title={change.entryId}>
          {change.entryId}
        </code>
        <span className="c-review-compact__meta">{entryMeta(change)}</span>
      </div>
      {change.kind === 'changed' && change.fieldChanges.length > 0 ? (
        <ul className="c-review-compact__chips">
          {change.fieldChanges.map((field, index) => (
            <li key={`${field.kind}:${field.pointer}:${index}`}>
              <KindGlyph kind={field.kind} />
              <code className="c-mono" title={field.pointer || '/'}>{field.pointer || '/'}</code>
            </li>
          ))}
          {change.fieldChangesTruncated ? (
            <li className="c-review-compact__meta">
              共 {change.fieldChangeCount} 个字段路径
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

function assetLabel(asset: Readonly<{ label: string; path: string }>): string {
  return asset.label || asset.path;
}

function AssetChangeRow({ change }: Readonly<{ change: AuthorVisibleAssetChange }>) {
  const subject = change.kind === 'removed' ? change.before : change.after;
  return (
    <li className="c-review-compact__row c-review-compact__row--block">
      <div className="c-review-compact__line">
        <KindGlyph kind={change.kind} />
        <span className="c-review-compact__name" title={change.assetId}>
          {assetLabel(subject)}
        </span>
        {change.kind === 'changed' && change.pathChange ? (
          <span className="c-review-compact__values">
            <code className="c-mono" title={change.pathChange.before}>{change.pathChange.before}</code>
            <span aria-hidden="true" className="c-review-compact__arrow">→</span>
            <code className="c-mono" title={change.pathChange.after}>{change.pathChange.after}</code>
          </span>
        ) : (
          <code className="c-mono c-review-compact__pointer" title={subject.path}>
            {subject.path}
          </code>
        )}
        {change.kind === 'changed' && change.contentChanged ? (
          <span className="c-review-compact__tag">内容已替换</span>
        ) : null}
        {change.kind === 'changed' && change.metadataChangeCount > 0 ? (
          <span className="c-review-compact__meta">{change.metadataChangeCount} 项元数据</span>
        ) : null}
      </div>
      {change.kind === 'changed' && change.metadataChanges.length > 0 ? (
        <ol className="c-review-compact__sublist">
          {change.metadataChanges.map((field) => (
            <ValueChangeRow change={field} key={`${field.kind}:${field.pointer}`} />
          ))}
        </ol>
      ) : null}
      {change.kind === 'changed' && change.metadataChangesTruncated ? (
        <p className="c-review-compact__meta">
          元数据当前显示 {change.metadataChanges.length} / {change.metadataChangeCount} 项;
          其余字段请进入资源分区核对。
        </p>
      ) : null}
    </li>
  );
}

function DiffStat({ added, removed }: Readonly<{ added: number; removed: number }>) {
  const total = added + removed;
  const addedPercent = total === 0 ? 0 : (added / total) * 100;
  return (
    <span className="c-review-compact__diffstat">
      <span className="c-review-compact__diffstat-count" data-kind="added">+{added}</span>
      <span className="c-review-compact__diffstat-count" data-kind="removed">−{removed}</span>
      <span aria-hidden="true" className="c-review-compact__diffstat-bar">
        {total === 0 ? (
          <span data-kind="unchanged" style={{ inlineSize: '100%' }} />
        ) : (
          <>
            <span data-kind="added" style={{ inlineSize: `${addedPercent}%` }} />
            <span data-kind="removed" style={{ inlineSize: `${100 - addedPercent}%` }} />
          </>
        )}
      </span>
    </span>
  );
}

function TextChangeRow({ change }: Readonly<{ change: AuthorVisibleTextChange }>) {
  return (
    <li className="c-review-compact__row">
      <KindGlyph kind={change.kind} />
      <code className="c-mono c-review-compact__pointer" title={change.path}>
        {change.path}
      </code>
      {change.moved ? <span className="c-review-compact__tag">顺序已调整</span> : null}
      {change.contentChanged ? <DiffStat added={change.addedLineCount} removed={change.removedLineCount} /> : null}
      <span className="c-review-compact__meta">
        {change.beforeLineCount} → {change.afterLineCount} 行 · {change.beforeByteLength} → {change.afterByteLength} B
      </span>
    </li>
  );
}

function VisibilityNotice({
  section,
  subject,
}: Readonly<{ section: DiffSectionVisibility; subject: string }>) {
  return section.truncated ? (
    <p className="c-review-compact__notice">
      当前显示 {section.visibleCount} / {section.totalCount} 项{subject};
      完整内容请进入对应单项分区核对。
    </p>
  ) : null;
}

const DIFF_TABS = [
  { id: 'package', label: '包字段' },
  { id: 'relations', label: '依赖' },
  { id: 'entries', label: '条目' },
  { id: 'assets', label: '资源' },
  { id: 'text', label: '文本' },
] as const;

type DiffTabId = (typeof DIFF_TABS)[number]['id'];

export interface ReviewDiffCompactProps {
  diff: ReviewDiffDisplayData;
}

export function ReviewDiffCompact({ diff }: ReviewDiffCompactProps) {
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
  const counts: Readonly<Record<DiffTabId, number>> = {
    package: diff.summary.packageFieldChanges,
    relations: diff.summary.relationChanges,
    entries: diff.summary.entryChanges,
    assets: diff.summary.assetChanges,
    text: diff.summary.textFileChanges,
  };
  const [active, setActive] = useState<DiffTabId>(
    () => DIFF_TABS.find((tab) => counts[tab.id] > 0)?.id ?? 'package',
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      DIFF_TABS.length,
      'horizontal',
    );
    if (nextIndex === null) return;
    const nextTab = DIFF_TABS[nextIndex];
    if (!nextTab) return;
    event.preventDefault();
    setActive(nextTab.id);
    tabRefs.current[nextIndex]?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby="review-compact-title" className="c-panel c-review-section c-review-compact">
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-compact-title">版本差异</h2>
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? '首次发布' : '相对上一版本'}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <div className="c-review-diff-identity">
          {diff.baselinePackage ? (
            <p>基线:<code className="c-mono">{diff.baselinePackage.id}@{diff.baselinePackage.version}</code></p>
          ) : <p>基线:无(首次发布)</p>}
          <p>当前:<code className="c-mono">{diff.currentPackage.id}@{diff.currentPackage.version}</code></p>
        </div>

        <div
          aria-label="差异分区"
          aria-orientation="horizontal"
          className="c-review-compact__tabs"
          role="tablist"
        >
          {DIFF_TABS.map((tab, index) => (
            <button
              aria-controls={`review-compact-panel-${tab.id}`}
              aria-selected={active === tab.id}
              className="c-review-compact__tab"
              data-active={active === tab.id ? 'true' : undefined}
              id={`review-compact-tab-${tab.id}`}
              key={tab.id}
              onClick={() => setActive(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              role="tab"
              tabIndex={active === tab.id ? 0 : -1}
              type="button"
            >
              {tab.label}
              <span className="c-review-compact__count" data-zero={counts[tab.id] === 0 ? 'true' : undefined}>
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </div>

        <div
          aria-labelledby={`review-compact-tab-${active}`}
          className="c-review-compact__panel"
          id={`review-compact-panel-${active}`}
          role="tabpanel"
          tabIndex={0}
        >
          {active === 'package' ? (
            <>
              {diff.packageChanges.length === 0 ? (
                <p className="c-review-empty">没有包字段变更。</p>
              ) : (
                <ol className="c-review-compact__list">
                  {diff.packageChanges.map((change) => (
                    <ValueChangeRow change={change} key={`${change.kind}:${change.pointer}`} />
                  ))}
                </ol>
              )}
              <VisibilityNotice section={diff.sections.packageChanges} subject="包字段变更" />
            </>
          ) : null}

          {active === 'relations' ? (
            <>
              {diff.relationChanges.length === 0 ? (
                <p className="c-review-empty">没有依赖关系变更。</p>
              ) : (
                <ul className="c-review-compact__list">
                  {diff.relationChanges.map((change) => (
                    <RelationChangeRow change={change} key={`${change.relation}:${change.targetId}`} />
                  ))}
                </ul>
              )}
              <VisibilityNotice section={diff.sections.relationChanges} subject="依赖关系变更" />
            </>
          ) : null}

          {active === 'entries' ? (
            <>
              {diff.entryChanges.length === 0 ? (
                <p className="c-review-empty">没有条目变更。</p>
              ) : (
                <ol className="c-review-compact__list">
                  {diff.entryChanges.map((change) => (
                    <EntryChangeRow change={change} key={change.entryId} />
                  ))}
                </ol>
              )}
              <VisibilityNotice section={diff.sections.entryChanges} subject="条目变更" />
              {diff.sections.entryFieldChanges.truncated ? (
                <p className="c-review-compact__notice">
                  字段路径当前显示 {diff.sections.entryFieldChanges.visibleCount} /
                  {' '}{diff.sections.entryFieldChanges.totalCount} 项;
                  其余路径请进入对应条目分区核对。
                </p>
              ) : null}
            </>
          ) : null}

          {active === 'assets' ? (
            <>
              {diff.assetChanges.length === 0 ? (
                <p className="c-review-empty">没有资源变更。</p>
              ) : (
                <ol className="c-review-compact__list">
                  {diff.assetChanges.map((change) => (
                    <AssetChangeRow change={change} key={change.assetId} />
                  ))}
                </ol>
              )}
              <VisibilityNotice section={diff.sections.assetChanges} subject="资源变更" />
              {diff.sections.valueChanges.truncated ? (
                <p className="c-review-compact__notice">
                  包与资源标量值当前显示 {diff.sections.valueChanges.visibleCount} /
                  {' '}{diff.sections.valueChanges.totalCount} 项;
                  其余值请进入对应单项分区核对。
                </p>
              ) : null}
            </>
          ) : null}

          {active === 'text' ? (
            <>
              <div className="c-review-compact__panel-hint">
                <WorkshopHelpHint label="文本差异">
                  <p>差异响应只包含行数与 UTF-8 字节数;Markdown/CSS 正文不会进入 React tree。</p>
                </WorkshopHelpHint>
              </div>
              {textChanges.length === 0 ? (
                <p className="c-review-empty">没有文本变更。</p>
              ) : (
                <ol className="c-review-compact__list">
                  {textChanges.map((change) => (
                    <TextChangeRow change={change} key={change.path} />
                  ))}
                </ol>
              )}
              <VisibilityNotice section={textVisibility} subject="文本文件变更" />
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
