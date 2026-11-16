'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  normalizeConfigurationSearchText,
  type ConfigurationItemStatusV1,
  type ConfigurationItemTypeV1,
} from '@daoyuan/previewer/view-model';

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
}>;

type Chip = 'all' | 'action' | 'changed' | 'updates';
type Sort = 'attention' | 'name' | 'type';

const ROW_HEIGHT = 40;
/** Rows drawn when the list cannot measure itself, and beyond each edge of the visible window. */
const FALLBACK_ROWS = 40;
const OVERSCAN = 6;
const STATUS_RANK: Readonly<Record<ConfigurationItemStatusV1, number>> = { action: 0, changed: 1, warning: 2, inactive: 3, ok: 4 };
const TYPE_RANK = { core: 0, component: 1, dlc: 2, mod: 3, group: 4 } as const;

function chipMatches(row: ConfigurationListRow, chip: Chip): boolean {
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
}: ConfigurationCategoryListProps) {
  const t = useTranslations(configurationWorkbenchMessages);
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
    action: rows.filter((row) => chipMatches(row, 'action')).length,
    changed: rows.filter((row) => chipMatches(row, 'changed')).length,
    updates: rows.filter((row) => chipMatches(row, 'updates')).length,
  }), [rows]);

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
        return left.name.localeCompare(right.name) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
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

  const first = viewportHeight > 0 ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN) : 0;
  const count = viewportHeight > 0 ? Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2 : FALLBACK_ROWS;
  const windowed = visibleRows.slice(first, first + count);
  const shownEnd = viewportHeight > 0
    ? Math.min(visibleRows.length, Math.floor((scrollTop + viewportHeight) / ROW_HEIGHT))
    : Math.min(visibleRows.length, FALLBACK_ROWS);
  const shownStart = visibleRows.length === 0 ? 0 : Math.min(visibleRows.length, Math.floor(scrollTop / ROW_HEIGHT) + 1);

  return (
    <div aria-label={title} className={styles.sheet} data-variant={variant} role={variant === 'overlay' ? 'dialog' : 'region'}>
      <div className={styles.sheet__head}>
        {leading}
        <h3>{title}</h3>
        <span className={styles.head__meta}>{rows.length}</span>
        <span className={styles.spacer} />
        <Button aria-label={t('list.close', { title })} onClick={onClose} size="icon-sm" type="button" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className={styles.sheet__tools}>
        <InputGroup>
          <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput
            aria-label={t('list.filter', { title })}
            onChange={(event) => changeFilter(event.currentTarget.value)}
            placeholder={t('list.filterPlaceholder', { count: rows.length })}
            type="search"
            value={filter}
          />
        </InputGroup>
        <div aria-label={t('list.chips')} className={cn('c-segmented', styles.sheet__chips)} role="group">
          {(['all', 'action', 'changed', 'updates'] as const).map((candidate) => (
            chipCounts[candidate] > 0 || candidate === 'all' ? (
              <button
                aria-pressed={chip === candidate}
                className="c-segmented__item"
                key={candidate}
                onClick={() => changeChip(candidate)}
                type="button"
              >
                {t(`list.chip.${candidate}`)} <b>{chipCounts[candidate]}</b>
              </button>
            ) : null
          ))}
        </div>
        <div className={styles.sheet__row}>
          <NativeSelect aria-label={t('list.sort')} onChange={(event) => changeSort(event.currentTarget.value as Sort)} size="sm" value={sort}>
            <NativeSelectOption value="attention">{t('list.sort.attention')}</NativeSelectOption>
            <NativeSelectOption value="name">{t('list.sort.name')}</NativeSelectOption>
            <NativeSelectOption value="type">{t('list.sort.type')}</NativeSelectOption>
          </NativeSelect>
          {publishers.length > 1 ? (
            <NativeSelect aria-label={t('list.publisher')} onChange={(event) => changePublisher(event.currentTarget.value)} size="sm" value={publisher}>
              <NativeSelectOption value="">{t('list.publisher.any')}</NativeSelectOption>
              {publishers.map((option) => (
                <NativeSelectOption key={option.key} value={option.key}>{option.label}</NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}
        </div>
      </div>
      <div
        className={styles.sheet__list}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        ref={listRef}
      >
        {visibleRows.length === 0 ? (
          <p className={styles.placeholder}>{t('list.empty')}</p>
        ) : (
          <ul aria-label={title} style={{ height: visibleRows.length * ROW_HEIGHT }}>
            {windowed.map((row, offset) => (
              <li
                aria-posinset={first + offset + 1}
                aria-setsize={visibleRows.length}
                key={row.id}
                style={{ top: (first + offset) * ROW_HEIGHT }}
              >
                <button
                  aria-current={selectedId === row.id || undefined}
                  className={styles.row}
                  onClick={() => onSelect(row.id)}
                  type="button"
                >
                  <span aria-hidden="true" className={styles.dot} data-tone={row.status} />
                  <span className={styles.row__name}>{row.name}{row.by ? <small>{row.by}</small> : null}</span>
                  <span className={styles.row__end} data-tone={row.status}>{row.end}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.sheet__foot}>
        <span>{t('list.range', { start: shownStart, end: shownEnd, total: visibleRows.length })}</span>
        <span>{t('list.selectToFocus')}</span>
      </div>
    </div>
  );
}
