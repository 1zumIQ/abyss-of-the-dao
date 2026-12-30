'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import {
  reviewDiffAssetLabel,
  reviewDiffAssetSubject,
  reviewDiffRelationRanges,
} from '@daoyuan/domain/content-diff';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import { ChangeList, ChangeRow } from '@daoyuan/release-presentation/ui/client/entry-preview/change-rows';
import type { ReviewDiffMetadataTransportV1 } from '@daoyuan/review/domain';
import { useReviewDiffChange } from '@daoyuan/review/ui/data/hooks';
import { reviewDiffCounts } from '@daoyuan/review/ui/display/diff-counts';
import { ReviewErrorNote, ReviewSkeleton } from '@daoyuan/review/ui/display/ReviewSection';
import { ChangeWord, TextChange, ValueChange } from '@daoyuan/review/ui/display/ValueChange';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';
import { useHistoryEntryState } from '@daoyuan/workshop-client/shell/use-history-entry-state';
import { type KeyboardEvent, useMemo, useRef } from 'react';

import { packageChangeFields } from './change-fields';
import { ReviewDiffEntries } from './ReviewDiffEntries';
import { VisibilityNotice, type ReviewDiffDisplayData } from './review-diff-parts';
import { usePages } from './use-pages';

import './ReviewDiffCompact.css';

const DIFF_TABS = [
  { id: 'package', label: 'diffTabs.workInformation' },
  { id: 'relations', label: 'arealabels.dependenciesAndConflicts' },
  { id: 'entries', label: 'reviewsubmissionmodal.entry' },
  { id: 'assets', label: 'diffTabs.imageAndFileInformation' },
  { id: 'text', label: 'diffTabs.text' },
] as const;
type DiffTabId = (typeof DIFF_TABS)[number]['id'];

function decodeDiffTab(value: unknown): DiffTabId | null {
  return DIFF_TABS.find((tab) => tab.id === value)?.id ?? null;
}

const CHANGES_PER_PAGE = 12;
/** Each open text file is read on its own. */
const TEXT_FILES_PER_PAGE = 6;

type Sides = Readonly<{ before: string; after: string }>;

/** The two versions a diff compares. */
export function ReviewDiffIdentity({ diff }: Readonly<{ diff: Pick<ReviewDiffMetadataTransportV1, 'baselinePackage' | 'currentPackage'> }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-review-diff-identity">
      <p>
        {diff.baselinePackage
          ? <>{translateCopy("reviewdiffcompact.comparisonVersion")}<code className="c-mono">{diff.baselinePackage.version}</code></>
          : translateCopy("reviewdiffcompact.firstPublication")}
      </p>
      <p>{translateCopy("reviewdiffcompact.currentVersion")}<code className="c-mono">{diff.currentPackage.version}</code></p>
    </div>
  );
}

function CountBadge({ count }: Readonly<{ count: number }>) {
  return <span className="c-review-compact__count" data-zero={count === 0 ? 'true' : undefined}>{count}</span>;
}

/** How many changes each part of the diff has, before the diff is read. */
export function ReviewDiffCounts({ diff }: Readonly<{ diff: ReviewDiffMetadataTransportV1 }>) {
  const translateCopy = useTranslations(messages);
  const counts = reviewDiffCounts(diff);
  return (
    <dl className="c-review-compact__counts">
      {DIFF_TABS.map(({ id, label }) => (
        <div key={id}>
          <dt>{translateCopy(label)}</dt>
          <dd><CountBadge count={counts[id]} /></dd>
        </div>
      ))}
    </dl>
  );
}

function PackageChanges({ sides, submissionId }: Readonly<{ sides: Sides; submissionId: string }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { data, error, mutate } = useReviewDiffChange(submissionId, { section: 'package' });
  const fields = useMemo(() => (data?.kind === 'package' ? packageChangeFields(data.changes, locale) : []), [data, locale]);
  const pages = usePages(fields, CHANGES_PER_PAGE);
  if (!data) return error ? <ReviewErrorNote onRetry={() => { void mutate(); }} /> : <ReviewSkeleton />;
  if (fields.length === 0) return <p className="c-empty-note">{translateCopy("reviewdiffcompact.noSpecificFieldChanges")}</p>;
  return (
    <>
      <ChangeList>
        {pages.items.map((change) => <ValueChange change={change} key={`${change.kind}:${change.pointer}`} sides={sides} />)}
      </ChangeList>
      <ConsumerReleaseInventoryPager {...pages.pager} />
    </>
  );
}

function RelationChanges({ diff }: Readonly<{ diff: ReviewDiffDisplayData }>) {
  const translateCopy = useTranslations(messages);
  const pages = usePages(diff.relationChanges, CHANGES_PER_PAGE);
  if (diff.relationChanges.length === 0) return <p className="c-empty-note">{translateCopy("reviewdiffcompact.noDependencyChanges")}</p>;
  return (
    <>
      <ChangeList>
        {pages.items.map((change) => {
          const ranges = reviewDiffRelationRanges(change);
          return (
            <ChangeRow
              key={`${change.relation}:${change.targetId}`}
              label={translateCopy(change.relation === 'dependency' ? "relationchangerow.dependency" : "relationchangerow.conflict")}
              pointer={change.targetId}
              value={(
                <>
                  <ChangeWord kind={change.kind} />{' '}
                  {change.kind === 'changed' ? `${ranges.before} → ${ranges.after}` : change.kind === 'added' ? ranges.after : ranges.before}
                </>
              )}
            />
          );
        })}
      </ChangeList>
      <ConsumerReleaseInventoryPager {...pages.pager} />
      <VisibilityNotice section={diff.sections.relationChanges} subject={translateCopy("reviewdiffcompact.dependencyChanges")} />
    </>
  );
}

function AssetChanges({ diff }: Readonly<{ diff: ReviewDiffDisplayData }>) {
  const translateCopy = useTranslations(messages);
  const pages = usePages(diff.assetChanges, CHANGES_PER_PAGE);
  if (diff.assetChanges.length === 0) return <p className="c-empty-note">{translateCopy("reviewdiffcompact.noImageOrFileInformationChanges")}</p>;
  return (
    <>
      <ChangeList>
        {pages.items.map((change) => {
          const subject = reviewDiffAssetSubject(change);
          const details = change.kind === 'changed' ? [
            ...(change.before.label === change.after.label ? [] : [`${change.before.label} → ${change.after.label}`]),
            ...(change.pathChange ? [`${change.pathChange.before} → ${change.pathChange.after}`] : []),
            ...(change.contentChanged ? [translateCopy("assetchangerow.contentReplaced")] : []),
          ] : [];
          return (
            <ChangeRow
              key={change.assetId}
              label={reviewDiffAssetLabel(subject)}
              pointer={subject.path}
              value={<><ChangeWord kind={change.kind} /> {details.join(' · ')}</>}
            />
          );
        })}
      </ChangeList>
      <ConsumerReleaseInventoryPager {...pages.pager} />
      <VisibilityNotice section={diff.sections.assetChanges} subject={translateCopy("reviewdiffcompact.imageAndFileInformationChanges")} />
    </>
  );
}

type TextFile = ReviewDiffDisplayData['styleChanges'][number];

function TextFileChange({ file, submissionId }: Readonly<{ file: TextFile; submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const { data, error, mutate } = useReviewDiffChange(submissionId, { path: file.path });
  const name = file.path === 'README.md' ? 'README' : file.path.split('/').at(-1)!;
  const label = file.moved ? `${name} · ${translateCopy("textchangerow.orderChanged")}` : name;
  if (data?.kind === 'text' && file.contentChanged) {
    return <TextChange after={data.after} before={data.before} label={label} pointer={file.path} />;
  }
  return (
    <ChangeRow label={label} pointer={file.path} value={<ChangeWord kind={file.kind} />}>
      {!file.contentChanged ? null : error ? <ReviewErrorNote onRetry={() => { void mutate(); }} /> : <ReviewSkeleton />}
    </ChangeRow>
  );
}

function TextChanges({ diff, submissionId }: Readonly<{ diff: ReviewDiffDisplayData; submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const files = [...(diff.readmeChange === null ? [] : [diff.readmeChange]), ...diff.styleChanges];
  const pages = usePages(files, TEXT_FILES_PER_PAGE);
  if (files.length === 0) return <p className="c-empty-note">{translateCopy("reviewdiffcompact.noTextChanges")}</p>;
  return (
    <>
      <ChangeList>
        {pages.items.map((file) => <TextFileChange file={file} key={file.path} submissionId={submissionId} />)}
      </ChangeList>
      <ConsumerReleaseInventoryPager {...pages.pager} />
      <VisibilityNotice section={diff.sections.styleChanges} subject={translateCopy("reviewdiffcompact.textFileChanges")} />
    </>
  );
}

export interface ReviewDiffCompactProps {
  diff: ReviewDiffDisplayData;
  submissionId: string;
}

export function ReviewDiffCompact({ diff, submissionId }: ReviewDiffCompactProps) {
  const translateCopy = useTranslations(messages);
  const counts = reviewDiffCounts(diff);
  const sides = { before: diff.baselinePackage?.version ?? '', after: diff.currentPackage.version };
  // The open tab is recorded on the history entry, so returning to the diff reopens it.
  const [active, setActive] = useHistoryEntryState<DiffTabId>(
    'review-diff-tab',
    () => (counts.entries > 0 ? 'entries' : DIFF_TABS.find((tab) => counts[tab.id] > 0)?.id ?? 'package'),
    decodeDiffTab,
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    const nextIndex = resolveRovingFocusIndex(event.key, currentIndex, DIFF_TABS.length, 'horizontal');
    if (nextIndex === null) return;
    event.preventDefault();
    setActive(DIFF_TABS[nextIndex]!.id);
    tabRefs.current[nextIndex]?.focus({ preventScroll: true });
  }

  return (
    <div className="c-review-compact">
      <div
        aria-label={translateCopy("reviewdiffcompact.diffSection")}
        aria-orientation="horizontal"
        className="c-segmented c-review-compact__tabs"
        role="tablist"
      >
        {DIFF_TABS.map(({ id, label }, index) => (
          <button
            aria-controls={`review-compact-panel-${id}`}
            aria-selected={active === id}
            className="c-segmented__item c-review-compact__tab"
            id={`review-compact-tab-${id}`}
            key={id}
            onClick={() => setActive(id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            role="tab"
            tabIndex={active === id ? 0 : -1}
            type="button"
          >
            {translateCopy(label)}
            <CountBadge count={counts[id]} />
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
        {active === 'package' ? <PackageChanges sides={sides} submissionId={submissionId} /> : null}
        {active === 'relations' ? <RelationChanges diff={diff} /> : null}
        {active === 'entries' ? <ReviewDiffEntries diff={diff} sides={sides} submissionId={submissionId} /> : null}
        {active === 'assets' ? <AssetChanges diff={diff} /> : null}
        {active === 'text' ? <TextChanges diff={diff} submissionId={submissionId} /> : null}
      </div>
    </div>
  );
}
