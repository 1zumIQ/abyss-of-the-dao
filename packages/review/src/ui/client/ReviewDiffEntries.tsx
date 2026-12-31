'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { entryFieldValue } from '@daoyuan/release-presentation/domain/entry-fields';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import { ChangeList, ChangeRow } from '@daoyuan/release-presentation/ui/client/entry-preview/change-rows';
import { SourceFold } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';
import { ReviewErrorNote, ReviewSkeleton } from '@daoyuan/review/ui/display/ReviewSection';
import { ValueChange } from '@daoyuan/review/ui/display/ValueChange';
import { useReviewDiffChange } from '@daoyuan/review/ui/data/hooks';
import { Badge } from '@daoyuan/ui/badge';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { conversionFields, entryChangeFields } from './change-fields';
import { KindGlyph, VisibilityNotice, type ReviewDiffDisplayData } from './review-diff-parts';
import { usePages } from './use-pages';

type EntryChange = ReviewDiffDisplayData['entryChanges'][number];
type Conversion = ReviewDiffDisplayData['conversions'][number];
type Row = Readonly<{ key: string; conversion: Conversion } | { key: string; change: EntryChange }>;
type Replacement = ReviewDiffDisplayData['replacements'][number];

const ROWS_PER_PAGE = 12;
const MEMBERS_PER_PAGE = 8;

/** The changed entries in package order; the ones converted alike are one row, where the first of them stands. */
function listRows({ conversions, entryChanges }: ReviewDiffDisplayData): readonly Row[] {
  const conversionOf = new Map(conversions.flatMap((conversion) => conversion.entryIds.map((id) => [id, conversion] as const)));
  return entryChanges.flatMap((change): Row[] => {
    const conversion = conversionOf.get(change.entryId);
    if (!conversion) return [{ key: change.entryId, change }];
    return conversion.entryIds[0] === change.entryId ? [{ key: `conversion:${change.entryId}`, conversion }] : [];
  });
}

function useEntryMeta() {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const fieldCount = (count: number) => (
    count === 1 ? translateCopy('entrymeta.fieldsOne') : translateCopy('entrymeta.fields', { value1: String(count) })
  );
  const kinds = (before: EntryKind, after: EntryKind) => (
    before === after ? entryKindLabel(after, locale) : `${entryKindLabel(before, locale)} → ${entryKindLabel(after, locale)}`
  );
  /** Where a moved entry was and is. Moves are relative to the other entries, so its own index can stay the same. */
  const move = (change: EntryChange | undefined) => {
    if (change?.kind !== 'changed' || !change.moved) return null;
    return change.beforeIndex === change.afterIndex
      ? translateCopy('textchangerow.orderChanged')
      : translateCopy('entrymeta.position', { value1: String(change.beforeIndex), value2: String(change.afterIndex) });
  };
  return {
    move,
    conversionTitle: ({ afterType, beforeType }: Conversion) => kinds(beforeType, afterType),
    conversion: ({ entryIds, fields }: Conversion) => (
      translateCopy('entrymeta.conversion', { value1: String(entryIds.length), value2: fieldCount(fields.length) })
    ),
    entry(change: EntryChange): string {
      if (change.kind === 'added') {
        return translateCopy('entrymeta.newPosition', { value1: entryKindLabel(change.afterType, locale), value2: String(change.afterIndex) });
      }
      if (change.kind === 'removed') {
        return translateCopy('entrymeta.previousPosition', { value1: entryKindLabel(change.beforeType, locale), value2: String(change.beforeIndex) });
      }
      const { afterType, beforeType } = change;
      return [
        kinds(beforeType, afterType),
        // The list compares a Regex or script by its resource, so its count is not the count of its fields.
        ...(change.fieldChangeCount > 0 && isWorkshopEntityEntryKind(beforeType) && isWorkshopEntityEntryKind(afterType)
          ? [fieldCount(change.fieldChangeCount)] : []),
        ...[move(change)].flatMap((moved) => moved ?? []),
      ].join(' · ');
    },
  };
}
type EntryKind = Conversion['afterType'];

function DetailTitle({ children, id, meta, name }: Readonly<{ children?: ReactNode; id?: string; meta: string; name: string }>) {
  return (
    <div className="c-review-entries__title">
      <h3>{name}</h3>
      <p>{meta}</p>
      {id ? <code className="c-mono">{id}</code> : null}
      {children}
    </div>
  );
}

function ConversionDetail({ conversion, sides }: Readonly<{ conversion: Conversion; sides: Sides }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const meta = useEntryMeta();
  return (
    <>
      <DetailTitle meta={meta.conversion(conversion)} name={meta.conversionTitle(conversion)} />
      <ChangeList>
        {conversionFields(conversion.fields, { imageLabels: {}, locale }).map((field) => (field.kind === 'varies'
          ? <ChangeRow key={field.pointer} pointer={field.pointer} value={translateCopy('conversion.varies')} />
          : <ValueChange change={field} key={field.pointer} sides={sides} />))}
      </ChangeList>
    </>
  );
}

function replacementTarget({ after, before }: Replacement): string {
  const [from, to] = [before, after].map((side) => (side === null ? null : `${side.target.packageId} · ${side.target.entryId}`));
  return from && to && from !== to ? `${from} → ${to}` : (to ?? from)!;
}

type Sides = Readonly<{ before: string; after: string }>;

function EntryDetail({ change, name, replacement, sides, submissionId }: Readonly<{
  change: EntryChange;
  name: string;
  replacement?: Replacement;
  sides: Sides;
  submissionId: string;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const meta = useEntryMeta();
  const { entryId } = change;
  const { data, error, mutate } = useReviewDiffChange(submissionId, { entryId });
  const detail = useMemo(() => {
    if (data?.kind !== 'entry') return null;
    const { content, fields } = entryChangeFields(data.change, { imageLabels: data.imageLabels, locale });
    // Long texts follow the values that read in a line.
    const long = (field: (typeof fields)[number]) => (
      [...('before' in field ? [field.before] : []), ...('after' in field ? [field.after] : [])]
        .some((value) => entryFieldValue(field.pointer, value, locale).phrase === null)
    );
    return { content, fields: [...fields.filter((field) => !long(field)), ...fields.filter(long)] };
  }, [data, locale]);
  return (
    <>
      <DetailTitle id={entryId} meta={meta.entry(change)} name={name}>
        {replacement ? (
          <p className="c-review-entries__target">
            <Badge variant="outline">{translateCopy('entrychangerow.inPlaceReplacement')}</Badge>
            <code className="c-mono">{replacementTarget(replacement)}</code>
          </p>
        ) : null}
      </DetailTitle>
      {detail ? (
        <>
          {detail.fields.length > 0 ? (
            <ChangeList>
              {detail.fields.map((field) => <ValueChange change={field} key={`${field.kind}:${field.pointer}`} sides={sides} />)}
            </ChangeList>
          ) : null}
          {detail.content === undefined ? null : (
            <SourceFold format="JSON" name={translateCopy('entrydetail.allFields')} source={JSON.stringify(detail.content, null, 2)} />
          )}
        </>
      ) : error ? <ReviewErrorNote onRetry={() => { void mutate(); }} /> : <ReviewSkeleton />}
    </>
  );
}

function RowButton({ children, current, expanded, kind, onOpen }: Readonly<{
  children: ReactNode;
  current: boolean;
  expanded?: boolean;
  kind?: EntryChange['kind'];
  onOpen(): void;
}>) {
  return (
    <button
      aria-current={current ? 'true' : undefined}
      aria-expanded={expanded}
      className={`c-review-entries__row${kind ? '' : ' c-review-entries__row--member'}`}
      onClick={onOpen}
      type="button"
    >
      {kind ? <KindGlyph kind={kind} /> : null}
      <span className="c-review-entries__row-text">{children}</span>
      {expanded === undefined ? null : <ChevronRight aria-hidden="true" />}
    </button>
  );
}

function ConversionMembers({ conversion, current, diff, onOpen }: Readonly<{
  conversion: Conversion;
  current: string;
  diff: ReviewDiffDisplayData;
  onOpen(entryId: string): void;
}>) {
  const meta = useEntryMeta();
  const pages = usePages(conversion.entryIds, MEMBERS_PER_PAGE);
  return (
    <>
      <ol aria-label={meta.conversionTitle(conversion)}>
        {pages.items.map((entryId) => {
          const move = meta.move(diff.entryChanges.find((change) => change.entryId === entryId));
          return (
            <li key={entryId}>
              <RowButton current={entryId === current} onOpen={() => { onOpen(entryId); }}>
                <span>{diff.entryLabels[entryId] ?? entryId}</span>
                {move ? <small>{move}</small> : null}
              </RowButton>
            </li>
          );
        })}
      </ol>
      <ConsumerReleaseInventoryPager {...pages.pager} />
    </>
  );
}

/** Changed entries in a list, and beside it the open one with every value it changed. A narrow page shows one at a time. */
export function ReviewDiffEntries({ diff, sides, submissionId }: Readonly<{
  diff: ReviewDiffDisplayData;
  sides: Sides;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const meta = useEntryMeta();
  const rows = useMemo(() => listRows(diff), [diff]);
  const pages = usePages(rows, ROWS_PER_PAGE);
  const first = rows[0];
  const [current, setCurrent] = useState(first?.key ?? '');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(first && 'conversion' in first ? [first.key] : []));
  const [pane, setPane] = useState<'list' | 'detail'>('list');
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const showPane = useRef(false);

  // Where only one pane fits, focus follows it instead of staying on a control that is gone.
  useEffect(() => {
    if (!showPane.current) return;
    showPane.current = false;
    const [shown, hidden] = pane === 'detail' ? [detailRef.current, listRef.current] : [listRef.current, detailRef.current];
    if (!shown || !hidden || getComputedStyle(hidden).display !== 'none') return;
    (pane === 'detail' ? shown : shown.querySelector<HTMLElement>('[aria-current="true"]') ?? shown).focus();
  }, [pane]);

  function show(next: 'list' | 'detail'): void {
    showPane.current = true;
    setPane(next);
  }

  function open(key: string): void {
    setCurrent(key);
    show('detail');
  }

  function openConversion(key: string): void {
    const collapse = current === key && expanded.has(key);
    setExpanded((keys) => new Set(collapse ? [...keys].filter((other) => other !== key) : [...keys, key]));
    open(key);
  }

  const name = (entryId: string) => diff.entryLabels[entryId] ?? entryId;
  const openRow = rows.find(({ key }) => key === current);
  const openChange = openRow && 'conversion' in openRow ? undefined : diff.entryChanges.find(({ entryId }) => entryId === current);

  if (rows.length === 0) return <p className="c-empty-note">{translateCopy('reviewdiffcompact.noEntryChanges')}</p>;
  return (
    <>
      <div className="c-review-entries" data-pane={pane}>
        <div className="c-review-entries__list" ref={listRef} tabIndex={-1}>
          <ol aria-label={translateCopy('reviewdiffcompact.entryChanges')}>
            {pages.items.map((row) => ('conversion' in row ? (
              <li key={row.key}>
                <RowButton
                  current={row.key === current}
                  expanded={expanded.has(row.key)}
                  kind="changed"
                  onOpen={() => { openConversion(row.key); }}
                >
                  <b>{meta.conversionTitle(row.conversion)}</b>
                  <small>{meta.conversion(row.conversion)}</small>
                </RowButton>
                {expanded.has(row.key) ? (
                  <ConversionMembers conversion={row.conversion} current={current} diff={diff} onOpen={open} />
                ) : null}
              </li>
            ) : (
              <li key={row.key}>
                <RowButton current={row.key === current} kind={row.change.kind} onOpen={() => { open(row.key); }}>
                  <b>{name(row.key)}</b>
                  <small>{meta.entry(row.change)}</small>
                </RowButton>
              </li>
            )))}
          </ol>
          <ConsumerReleaseInventoryPager {...pages.pager} />
        </div>
        <div className="c-review-entries__detail" ref={detailRef} tabIndex={-1}>
          <button className="c-review-entries__back" onClick={() => { show('list'); }} type="button">
            <ChevronLeft aria-hidden="true" />
            {translateCopy('reviewdiffcompact.entryChanges')}
          </button>
          {openRow && 'conversion' in openRow ? <ConversionDetail conversion={openRow.conversion} sides={sides} /> : null}
          {openChange ? (
            <EntryDetail
              change={openChange}
              key={openChange.entryId}
              name={name(openChange.entryId)}
              replacement={diff.replacements.find(({ entryId }) => entryId === openChange.entryId)}
              sides={sides}
              submissionId={submissionId}
            />
          ) : null}
        </div>
      </div>
      <VisibilityNotice section={diff.sections.entryChanges} subject={translateCopy('reviewdiffcompact.entryChanges')} />
    </>
  );
}
