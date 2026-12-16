'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  type KeyboardEvent,
  useRef,
} from 'react';

import type { PackageIdentityV1 } from '@daoyuan/domain/mod-content/manifest';
import {
  TextDiffScopeHint,
} from '@daoyuan/review/ui/text-diff-scope-hint';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';
import { useHistoryEntryState } from '@daoyuan/workshop-client/shell/use-history-entry-state';
import { Badge } from '@daoyuan/ui/badge';

import './ReviewDiffCompact.css';

// Shown verbatim; the transport owns the entry-kind vocabulary.
type EntryType = string;
type AuthorVisibleScalar = string | number | boolean | null;
type AuthorVisibleValueChange =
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

type AuthorVisibleEntryFieldChange =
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

type AuthorVisibleRelationChange = Readonly<{
  kind: 'added' | 'removed' | 'changed';
  relation: 'dependency' | 'conflict';
  targetId: string;
  beforeRange: string | null;
  afterRange: string | null;
}>;

type AuthorVisibleEntryChange =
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

type AuthorVisibleAsset = Readonly<{
  assetId: string;
  label: string;
  path: string;
}>;
type AuthorVisibleAssetChange =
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

type AuthorVisibleTextChange = Readonly<{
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

type AuthorVisibleReplacementSide = Readonly<{
  target: Readonly<{ packageId: string; entryId: string }>;
}> | null;

/** A visible entry change that is an in-place replacement on either side. */
type AuthorVisibleReplacement = Readonly<{
  entryId: string;
  before: AuthorVisibleReplacementSide;
  after: AuthorVisibleReplacementSide;
}>;

type DiffSectionVisibility = Readonly<{
  totalCount: number;
  visibleCount: number;
  truncated: boolean;
}>;

type ReviewDiffDisplayData = Readonly<{
  isInitialRelease: boolean;
  baselinePackage: PackageIdentityV1 | null;
  currentPackage: PackageIdentityV1;
  packageChanges: readonly AuthorVisibleValueChange[];
  relationChanges: readonly AuthorVisibleRelationChange[];
  entryChanges: readonly AuthorVisibleEntryChange[];
  assetChanges: readonly AuthorVisibleAssetChange[];
  readmeChange: AuthorVisibleTextChange | null;
  styleChanges: readonly AuthorVisibleTextChange[];
  /** Entry changes that are in-place replacements; absent where the diff does not say. */
  replacements?: readonly AuthorVisibleReplacement[];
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

type ChangeKind = 'added' | 'removed' | 'changed';



const KIND_GLYPH: Readonly<Record<ChangeKind, string>> = {
  added: '+',
  removed: '−',
  changed: '~',
};

function KindGlyph({ kind }: Readonly<{ kind: ChangeKind }>) {
  const translateCopy = useTranslations(messages);
  const KIND_LABEL: Readonly<Record<ChangeKind, string>> = {
  added: translateCopy("kindLabel.added"),
  removed: translateCopy("feedbacklocatoreditor.remove"),
  changed: translateCopy("kindLabel.modified"),
};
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
  const translateCopy = useTranslations(messages);
  return (
    <li className="c-review-compact__row">
      <KindGlyph kind={change.kind} />
      <span className="c-review-compact__name">
        {change.relation === 'dependency' ? translateCopy("relationchangerow.dependency") : translateCopy("relationchangerow.conflict")}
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

function entryMeta(change: AuthorVisibleEntryChange, locale: Locale = DEFAULT_LOCALE): string {
  if (change.kind === 'added') return translate(messages, locale, "entrymeta.newPosition", { value1: String(change.afterType), value2: String(change.afterIndex) });
  if (change.kind === 'removed') return translate(messages, locale, "entrymeta.previousPosition", { value1: String(change.beforeType), value2: String(change.beforeIndex) });
  const parts = [
    `${change.beforeType} → ${change.afterType}`,
    translate(messages, locale, "entrymeta.position", { value1: String(change.beforeIndex), value2: String(change.afterIndex) }),
  ];
  if (change.moved) parts.push(translate(messages, locale, "textchangerow.orderChanged"));
  if (change.fieldChangeCount > 0) parts.push(translate(messages, locale, "entrymeta.fields", { value1: String(change.fieldChangeCount) }));
  return parts.join(' · ');
}

function replacementTargetText(replacement: AuthorVisibleReplacement): string {
  const format = (side: AuthorVisibleReplacementSide) => (
    side === null ? null : `${side.target.packageId} · ${side.target.entryId}`
  );
  const before = format(replacement.before);
  const after = format(replacement.after);
  if (before !== null && after !== null && before !== after) return `${before} → ${after}`;
  return (after ?? before)!;
}

function EntryChangeRow({
  change,
  replacement,
}: Readonly<{ change: AuthorVisibleEntryChange; replacement?: AuthorVisibleReplacement }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <li className="c-review-compact__row c-review-compact__row--block">
      <div className="c-review-compact__line">
        <KindGlyph kind={change.kind} />
        <code className="c-mono c-review-compact__pointer" title={change.entryId}>
          {change.entryId}
        </code>
        <span className="c-review-compact__meta">{entryMeta(change, locale)}</span>
      </div>
      {replacement ? (
        <div className="c-review-compact__line">
          <Badge variant="outline">{translateCopy("entrychangerow.inPlaceReplacement")}</Badge>
          <code className="c-mono c-review-compact__pointer" title={replacementTargetText(replacement)}>
            {replacementTargetText(replacement)}
          </code>
        </div>
      ) : null}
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
              {translateCopy("entrychangerow.total")}{change.fieldChangeCount} {translateCopy("entrychangerow.fieldPaths")}</li>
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
  const translateCopy = useTranslations(messages);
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
          <Badge variant="outline">{translateCopy("assetchangerow.contentReplaced")}</Badge>
        ) : null}
        {change.kind === 'changed' && change.metadataChangeCount > 0 ? (
          <span className="c-review-compact__meta">{change.metadataChangeCount} {translateCopy("assetchangerow.specificFields")}</span>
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
          {translateCopy("assetchangerow.specificFieldsCurrentlyShown")}{change.metadataChanges.length} / {change.metadataChangeCount} {translateCopy("assetchangerow.itemsCheckRemainingFieldsInImagesAndFiles")}</p>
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
  const translateCopy = useTranslations(messages);
  return (
    <li className="c-review-compact__row c-review-compact__row--text">
      <KindGlyph kind={change.kind} />
      <code className="c-mono c-review-compact__pointer" title={change.path}>
        {change.path}
      </code>
      {change.moved ? <Badge variant="outline">{translateCopy("textchangerow.orderChanged")}</Badge> : null}
      {change.contentChanged ? <DiffStat added={change.addedLineCount} removed={change.removedLineCount} /> : null}
      <span className="c-review-compact__meta">
        {change.beforeLineCount} → {change.afterLineCount} {translateCopy("textchangerow.linesContentSize")} {change.beforeByteLength} → {change.afterByteLength} {translateCopy("textchangerow.bytes")}</span>
    </li>
  );
}

function VisibilityNotice({
  section,
  subject,
}: Readonly<{ section: DiffSectionVisibility; subject: string }>) {
  const translateCopy = useTranslations(messages);
  return section.truncated ? (
    <p className="c-review-compact__notice">
      {translateCopy("visibilitynotice.currentlyShowing")}{section.visibleCount} / {section.totalCount} {translateCopy("visibilitynotice.items")}{subject}{translateCopy("visibilitynotice.checkCompleteContentInItsIndividualSection")}</p>
  ) : null;
}

function getDiffTabs(locale: Locale = DEFAULT_LOCALE) {
  return [
  { id: 'package', label: translate(messages, locale, "diffTabs.workInformation") },
  { id: 'relations', label: translate(messages, locale, "relationchangerow.dependency") },
  { id: 'entries', label: translate(messages, locale, "reviewsubmissionmodal.entry") },
  { id: 'assets', label: translate(messages, locale, "diffTabs.imageAndFileInformation") },
  { id: 'text', label: translate(messages, locale, "diffTabs.text") },
] as const;
}


type DiffTabId = ReturnType<typeof getDiffTabs>[number]['id'];

function decodeDiffTab(value: unknown): DiffTabId | null {
  return getDiffTabs().find((tab) => tab.id === value)?.id ?? null;
}

export interface ReviewDiffCompactProps {
  diff: ReviewDiffDisplayData;
}

export function ReviewDiffCompact({ diff }: ReviewDiffCompactProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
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
  // The open tab is recorded on the history entry, so returning to the diff reopens it.
  const [active, setActive] = useHistoryEntryState<DiffTabId>(
    'review-diff-tab',
    () => getDiffTabs(locale).find((tab) => counts[tab.id] > 0)?.id ?? 'package',
    decodeDiffTab,
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      getDiffTabs(locale).length,
      'horizontal',
    );
    if (nextIndex === null) return;
    const nextTab = getDiffTabs(locale)[nextIndex];
    if (!nextTab) return;
    event.preventDefault();
    setActive(nextTab.id);
    tabRefs.current[nextIndex]?.focus({ preventScroll: true });
  }

  return (
    <div className="c-review-compact">
      <div className="c-review-diff-identity">
        {diff.baselinePackage ? (
          <p>
            {translateCopy("reviewdiffcompact.comparisonVersion")}<code className="c-mono">{diff.baselinePackage.version}</code>
          </p>
        ) : (
          <p>{translateCopy("reviewdiffcompact.firstPublication")}</p>
        )}
        <p>
          {translateCopy("reviewdiffcompact.currentVersion")}<code className="c-mono">{diff.currentPackage.version}</code>
        </p>
      </div>

      <div
        aria-label={translateCopy("reviewdiffcompact.diffSection")}
        aria-orientation="horizontal"
        className="c-segmented c-review-compact__tabs"
        role="tablist"
      >
        {getDiffTabs(locale).map((tab, index) => (
          <button
            aria-controls={`review-compact-panel-${tab.id}`}
            aria-selected={active === tab.id}
            className="c-segmented__item c-review-compact__tab"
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
              <p className="c-empty-note">{translateCopy("reviewdiffcompact.noSpecificFieldChanges")}</p>
            ) : (
              <ol className="c-review-compact__list">
                {diff.packageChanges.map((change) => (
                  <ValueChangeRow change={change} key={`${change.kind}:${change.pointer}`} />
                ))}
              </ol>
            )}
            <VisibilityNotice section={diff.sections.packageChanges} subject={translateCopy("reviewdiffcompact.specificFieldChanges")} />
          </>
        ) : null}

        {active === 'relations' ? (
          <>
            {diff.relationChanges.length === 0 ? (
              <p className="c-empty-note">{translateCopy("reviewdiffcompact.noDependencyChanges")}</p>
            ) : (
              <ul className="c-review-compact__list">
                {diff.relationChanges.map((change) => (
                  <RelationChangeRow change={change} key={`${change.relation}:${change.targetId}`} />
                ))}
              </ul>
            )}
            <VisibilityNotice section={diff.sections.relationChanges} subject={translateCopy("reviewdiffcompact.dependencyChanges")} />
          </>
        ) : null}

        {active === 'entries' ? (
          <>
            {diff.entryChanges.length === 0 ? (
              <p className="c-empty-note">{translateCopy("reviewdiffcompact.noEntryChanges")}</p>
            ) : (
              <ol className="c-review-compact__list">
                {diff.entryChanges.map((change) => (
                  <EntryChangeRow
                    change={change}
                    key={change.entryId}
                    replacement={diff.replacements?.find(({ entryId }) => entryId === change.entryId)}
                  />
                ))}
              </ol>
            )}
            <VisibilityNotice section={diff.sections.entryChanges} subject={translateCopy("reviewdiffcompact.entryChanges")} />
            {diff.sections.entryFieldChanges.truncated ? (
              <p className="c-review-compact__notice">
                {translateCopy("assetchangerow.specificFieldsCurrentlyShown")}{diff.sections.entryFieldChanges.visibleCount} /
                {' '}{diff.sections.entryFieldChanges.totalCount} {translateCopy("reviewdiffcompact.itemsCheckRemainingPathsInTheCorrespondingEntrySection")}</p>
            ) : null}
          </>
        ) : null}

        {active === 'assets' ? (
          <>
            {diff.assetChanges.length === 0 ? (
              <p className="c-empty-note">{translateCopy("reviewdiffcompact.noImageOrFileInformationChanges")}</p>
            ) : (
              <ol className="c-review-compact__list">
                {diff.assetChanges.map((change) => (
                  <AssetChangeRow change={change} key={change.assetId} />
                ))}
              </ol>
            )}
            <VisibilityNotice section={diff.sections.assetChanges} subject={translateCopy("reviewdiffcompact.imageAndFileInformationChanges")} />
            {diff.sections.styleChanges.totalCount > 0 ? (
              <p className="c-review-compact__notice">
                {translateCopy("reviewdiffcompact.cssStyleChangesAreSummarizedInText")}</p>
            ) : null}
            {diff.assetChanges.some((c) => c.kind === 'changed' && c.metadataChangesTruncated) ? (
              <p className="c-review-compact__notice">
                {translateCopy("reviewdiffcompact.someImagesHaveTooManySpecificFieldsAndAre")}</p>
            ) : null}
          </>
        ) : null}

        {active === 'text' ? (
          <>
            <div className="c-review-compact__panel-hint">
              <TextDiffScopeHint label={translateCopy("reviewdiffcompact.textDiff")} />
            </div>
            {textChanges.length === 0 ? (
              <p className="c-empty-note">{translateCopy("reviewdiffcompact.noTextChanges")}</p>
            ) : (
              <ol className="c-review-compact__list">
                {textChanges.map((change) => (
                  <TextChangeRow change={change} key={change.path} />
                ))}
              </ol>
            )}
            <VisibilityNotice section={textVisibility} subject={translateCopy("reviewdiffcompact.textFileChanges")} />
          </>
        ) : null}
      </div>
    </div>
  );
}
