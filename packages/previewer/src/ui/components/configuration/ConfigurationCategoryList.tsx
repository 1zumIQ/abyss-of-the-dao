'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  normalizeConfigurationSearchText,
  type ConfigurationItemStatusV1,
  type ConfigurationItemTypeV1,
} from '@daoyuan/previewer/view-model';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import styles from './configuration.module.css';

/** One row of a category list: an item, or a group for the "what they build on" facet. */
export type ConfigurationListRow = Readonly<{
  id: string;
  name: string;
  /** Publisher or the group's anchor, shown small after the name. */
  by: string;
  status: ConfigurationItemStatusV1;
  type: ConfigurationItemTypeV1 | 'group';
  /** Version or count at the row's end. */
  end: string;
  hasUpdate: boolean;
  publisherKey: string | null;
  /** An item the adjustments take out: its dot reads muted, its end keeps the adjusted gold. */
  removing?: boolean;
  builtin?: boolean;
}>;

const chips = ['all', 'builtin', 'external', 'action', 'changed', 'updates'] as const;
type Chip = typeof chips[number];
type Sort = 'attention' | 'name' | 'type';

/** Row pitch: 40px over the desktop map, 52px two-line rows in a phone sheet. */
const ROW_HEIGHT = { overlay: 40, sheet: 52 } as const;
/** Rows drawn when the list cannot measure itself, and beyond each edge of the visible window. */
const FALLBACK_ROWS = 40;
const OVERSCAN = 6;
const STATUS_RANK: Readonly<Record<ConfigurationItemStatusV1, number>> = { action: 0, changed: 1, warning: 2, inactive: 3, ok: 4 };
const TYPE_RANK = { core: 0, dlc: 1, mod: 2, group: 3 } as const;
// The collator String#localeCompare would build for each comparison.
const rowNameCollator = new Intl.Collator();

function chipMatches(row: ConfigurationListRow, chip: Chip): boolean {
  if (chip === 'builtin') return !!row.builtin;
  if (chip === 'external') return row.type === 'dlc' && !row.builtin;
  if (chip === 'action') return row.status === 'action';
  if (chip === 'changed') return row.status === 'changed';
  if (chip === 'updates') return row.hasUpdate;
  return true;
}

interface ConfigurationCategoryListProps {
  title: string;
  rows: readonly ConfigurationListRow[];
  selectedId: string | null;
  publishers: readonly Readonly<{ key: string; label: string }>[];
  onSelect(id: string): void;
  onClose(): void;
  /** Over the map's edge on the desktop; in a phone sheet it fills the sheet, which owns the dialog. */
  variant?: 'overlay' | 'sheet';
  /** A control before the title, such as a phone sheet's way back to Browse. */
  leading?: ReactNode;
  /** The filter's placeholder; "Filter {count} {title}" when omitted. */
  filterPlaceholder?: string;
}

/** A category's own list over the graph's edge: filtered, sorted and windowed. It closes back to the graph. */
export function ConfigurationCategoryList({
  title,
  rows,
  selectedId,
  publishers,
  onSelect,
  onClose,
  variant = 'overlay',
  leading,
  filterPlaceholder,
}: ConfigurationCategoryListProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const rowHeight = ROW_HEIGHT[variant];
  const sheet = variant === 'sheet';
  const [filter, setFilter] = useState('');
  const [chip, setChip] = useState<Chip>('all');
  const [sort, setSort] = useState<Sort>('attention');
  const [publisher, setPublisher] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setViewportHeight(list.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const chipCounts = useMemo(() => ({
    all: rows.length,
    builtin: rows.filter(row => chipMatches(row, 'builtin')).length,
    external: rows.filter(row => chipMatches(row, 'external')).length,
    action: rows.filter((row) => chipMatches(row, 'action')).length,
    changed: rows.filter((row) => chipMatches(row, 'changed')).length,
    updates: rows.filter((row) => chipMatches(row, 'updates')).length,
  }), [rows]);

  const builtinList = chipCounts.builtin > 0 && rows.every(row => row.type === 'dlc');
  const visibleChips = chips.filter(candidate => {
    if (candidate === 'all' || candidate === chip) return true;
    if (candidate === 'builtin' || candidate === 'external') return builtinList && chipCounts.external > 0;
    return chipCounts[candidate] > 0 || (sheet && !builtinList);
  });
  const visibleRows = useMemo(() => {
    const needle = normalizeConfigurationSearchText(filter.trim());
    return rows
      .filter((row) => chipMatches(row, chip))
      .filter((row) => publisher === '' || row.publisherKey === publisher)
      .filter((row) => needle === '' || normalizeConfigurationSearchText(`${row.name} ${row.by}`).includes(needle))
      .sort((left, right) => {
        if (sort === 'attention') {
          const byStatus = STATUS_RANK[left.status] - STATUS_RANK[right.status];
          if (byStatus !== 0) return byStatus;
        }
        if (sort === 'type') {
          const byType = TYPE_RANK[left.type] - TYPE_RANK[right.type];
          if (byType !== 0) return byType;
        }
        return rowNameCollator.compare(left.name, right.name) || compareUtf16CodeUnits(left.id, right.id);
      });
  }, [chip, filter, publisher, rows, sort]);

  // A new filter or order starts the window at the top.
  const restart = <Value,>(set: (value: Value) => void) => (value: Value) => {
    set(value);
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrollTop(0);
  };
  const changeFilter = restart(setFilter);
  const changeChip = restart(setChip);
  const changeSort = restart(setSort);
  const changePublisher = restart(setPublisher);

  const first = viewportHeight > 0 ? Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN) : 0;
  const count = viewportHeight > 0 ? Math.ceil(viewportHeight / rowHeight) + OVERSCAN * 2 : FALLBACK_ROWS;
  const windowed = visibleRows.slice(first, first + count);
  const shownEnd = viewportHeight > 0
    ? Math.min(visibleRows.length, Math.floor((scrollTop + viewportHeight) / rowHeight))
    : Math.min(visibleRows.length, FALLBACK_ROWS);
  const shownStart = visibleRows.length === 0 ? 0 : Math.min(visibleRows.length, Math.floor(scrollTop / rowHeight) + 1);
  const range = { start: shownStart, end: shownEnd, total: visibleRows.length };

  return (
    <div aria-label={title} className={styles.sheet} data-variant={variant} role={variant === 'overlay' ? 'dialog' : 'region'}>
      <div className={styles.sheet__head}>
        {leading}
        <h3>{title}</h3>
        <span className={sheet ? styles.tag : styles.head__meta}>{rows.length}</span>
        <span className={styles.spacer} />
        <Button aria-label={t('list.close', { title })} onClick={onClose} size={sheet ? 'icon' : 'icon-sm'} type="button" variant={sheet ? 'outline' : 'ghost'}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className={styles.sheet__tools}>
        <InputGroup className={styles.searchField}>
          <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput
            aria-label={t('list.filter', { title })}
            onChange={(event) => changeFilter(event.currentTarget.value)}
            placeholder={filterPlaceholder ?? t('list.filterPlaceholder', { count: rows.length, title })}
            type="search"
            value={filter}
          />
        </InputGroup>
        <div aria-label={t('list.chips')} className={styles.sheet__chips} role="group">
          {visibleChips.map((candidate) => (
            <button
              aria-pressed={chip === candidate}
              className={styles.chip}
              key={candidate}
              onClick={() => changeChip(candidate)}
              type="button"
            >
              {t(`list.chip.${candidate}`)} <b>{chipCounts[candidate]}</b>
            </button>
          ))}
          {/* A phone sheet sorts from a chip at the row's end: "Sort: attention ▾". */}
          {sheet ? (
            <label className={styles.chip} data-select="true">
              {t('list.sortOption', { option: t(`list.sortShort.${sort}`) })}
              <span aria-hidden="true">▾</span>
              <select aria-label={t('list.sort')} onChange={(event) => changeSort(event.currentTarget.value as Sort)} value={sort}>
                {(['attention', 'name', 'type'] as const).map((option) => (
                  <option key={option} value={option}>{t('list.sortOption', { option: t(`list.sort.${option}`) })}</option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {sheet ? null : (
        <div className={styles.sheet__row}>
          {/* Each option reads with its control's name, as the closed select shows only the chosen one. */}
          <NativeSelect aria-label={t('list.sort')} className={styles.select} onChange={(event) => changeSort(event.currentTarget.value as Sort)} size="sm" value={sort}>
            {(['attention', 'name', 'type'] as const).map((option) => (
              <NativeSelectOption key={option} value={option}>
                {t('list.sortOption', { option: t(`list.sort.${option}`) })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label={t('list.publisher')}
            className={styles.select}
            disabled={publishers.length === 0}
            onChange={(event) => changePublisher(event.currentTarget.value)}
            size="sm"
            value={publisher}
          >
            <NativeSelectOption value="">{t('list.publisherOption', { option: t('list.publisher.any') })}</NativeSelectOption>
            {publishers.map((option) => (
              <NativeSelectOption key={option.key} value={option.key}>
                {t('list.publisherOption', { option: option.label })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        )}
      </div>
      <div
        className={styles.sheet__list}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        ref={listRef}
      >
        {visibleRows.length === 0 ? (
          <p className={styles.placeholder}>{t('list.empty')}</p>
        ) : (
          <ul aria-label={title} style={{ height: visibleRows.length * rowHeight }}>
            {windowed.map((row, offset) => (
              <li
                aria-posinset={first + offset + 1}
                aria-setsize={visibleRows.length}
                key={row.id}
                style={{ top: (first + offset) * rowHeight }}
              >
                <button
                  aria-current={selectedId === row.id || undefined}
                  className={styles.row}
                  onClick={() => onSelect(row.id)}
                  type="button"
                >
                  <span aria-hidden="true" className={styles.dot} data-tone={row.removing ? 'inactive' : row.status} />
                  {sheet ? (
                    <span className={styles.row__main}>
                      <span className={styles.row__name}>{row.name}</span>
                      {row.by ? <span className={styles.row__sub}>{row.builtin ? t('list.chip.builtin') : row.by}</span> : null}
                    </span>
                  ) : <span className={styles.row__name}>{row.name}{row.by ? <small>{row.builtin ? t('list.chip.builtin') : row.by}</small> : null}</span>}
                  <span className={styles.row__end} data-tone={row.status === 'ok' && row.hasUpdate ? 'changed' : row.status}>{row.end}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {sheet && (
          <p className={styles.sheet__foot}>
            {t(range.end < range.total ? 'list.rangeMore' : 'list.range', range)}
          </p>
        )}
      </div>
      {!sheet && (
        <div className={styles.sheet__foot}>
          <span>{t(range.end < range.total ? 'list.rangeMore' : 'list.range', range)}</span>
          <span>{t('list.selectToFocus')}</span>
        </div>
      )}
    </div>
  );
}
