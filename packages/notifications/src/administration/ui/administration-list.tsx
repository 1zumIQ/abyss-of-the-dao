'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { identityTone } from '@daoyuan/ui/identity-tone';
import { ListSearchField, useSearchDraft } from '@daoyuan/ui/list-controls';
import { NOTIFICATION_ADMIN_PAGE_SIZE, NOTIFICATION_ADMIN_SEARCH_MAX_CHARS } from '@daoyuan/notifications/contracts';

import { messages } from './messages';
import './administration-list.css';

/*
 * The administration list vocabulary of the Workshop frame (tabs, toolbar, search, filters, table,
 * pager) for lists that keep their state in the page rather than in links. They draw the
 * frame's shared administration classes, whose styles the host's frame supplies; the Wiki reaches
 * this package too, so it cannot import the Workshop's list components.
 */

/** The page's lists as tabs, each with its own count. */
export function AdministrationTabs<Tab extends string>({ label, tabs, value, onChange }: Readonly<{
  label: string;
  tabs: readonly Readonly<{ value: Tab; label: string; count: ReactNode; attention?: boolean }>[];
  value: Tab;
  onChange(tab: Tab): void;
}>) {
  return <nav aria-label={label} className="c-admin-detail-tabs">
    {tabs.map((tab) => <button
      key={tab.value}
      aria-current={tab.value === value ? 'page' : undefined}
      type="button"
      onClick={() => onChange(tab.value)}
    >
      {tab.label}
      <span className="c-admin-detail-tabs__count" data-tone={tab.attention ? 'attention' : undefined}>{tab.count}</span>
    </button>)}
  </nav>;
}

export function AdministrationToolbar({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="c-admin-toolbar">{children}</div>;
}

/** A list search that applies once typing pauses; `shortcutHint` shows the `/` key that focuses it. */
export function AdministrationSearch({ label, placeholder, value, onCommit, shortcutHint }: Readonly<{
  label: string;
  placeholder: string;
  value: string;
  onCommit(value: string): void;
  shortcutHint?: boolean;
}>) {
  const [draft, setDraft] = useSearchDraft({ normalize: (text) => text.trim(), onCommit, value });
  return <ListSearchField
    maxCodePoints={NOTIFICATION_ADMIN_SEARCH_MAX_CHARS}
    search={{ label, placeholder, value: draft, onValueChange: setDraft }}
    shortcutHint={shortcutHint}
  />;
}

/** One filter as a segmented row; picking an option applies it at once. */
export function AdministrationFilter<Value extends string>({ label, value, options, onChange }: Readonly<{
  label: string;
  value: Value;
  options: readonly Readonly<{ value: Value; label: string }>[];
  onChange(value: Value): void;
}>) {
  const labelId = useId();
  return <div className="c-admin-filter">
    <span className="c-admin-filter__label" id={labelId}>{label}</span>
    <div aria-labelledby={labelId} className="c-segmented" role="group">
      {options.map((option) => <button
        key={option.value}
        aria-pressed={option.value === value}
        className="c-segmented__item"
        type="button"
        onClick={() => onChange(option.value)}
      >{option.label}</button>)}
    </div>
  </div>;
}

/** The toolbar's result count, announced when a search or filter changes it. */
export function AdministrationCount({ children }: Readonly<{ children: ReactNode }>) {
  return <span className="c-admin-toolbar__count" role="status">{children}</span>;
}

/** The list's table; `compact` rows suit a long list of people and messages. */
export function AdministrationTable({ label, compact = false, children }: Readonly<{ label: string; compact?: boolean; children: ReactNode }>) {
  return <div className={`c-admin-table c-notification-admin-table${compact ? ' c-admin-table--compact' : ''}`}>
    <table aria-label={label}>{children}</table>
  </div>;
}

/** A day without its year or time, e.g. a poll's deadline: "Nov 20". */
export function useAdministrationDayFormat(): (time: number) => string {
  const { locale } = useLocale();
  const format = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }), [locale]);
  return (time) => format.format(time);
}

/** Publication date and time in the viewer's language. */
export function useAdministrationDateFormat(): (time: number) => string {
  const { locale } = useLocale();
  const format = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);
  return (time) => format.format(time);
}

export function useAdministrationNumberFormat(): (value: number) => string {
  const { locale } = useLocale();
  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  return (value) => format.format(value);
}

/** Cursor pages: Previous returns along the cursors that led here; any query change starts over. */
export function useCursorPages<Cursor>(queryKey: string): Readonly<{
  cursor: Cursor | null;
  index: number;
  next(cursor: Cursor): void;
  previous(): void;
}> {
  const [state, setState] = useState<Readonly<{ key: string; trail: readonly (Cursor | null)[] }>>({ key: queryKey, trail: [null] });
  const trail = state.key === queryKey ? state.trail : [null];
  return {
    cursor: trail.at(-1) ?? null,
    index: trail.length - 1,
    next: (cursor) => setState({ key: queryKey, trail: [...trail, cursor] }),
    previous: () => setState({ key: queryKey, trail: trail.length > 1 ? trail.slice(0, -1) : trail }),
  };
}

/** The pager under a cursor list: the rows shown out of the matching total, newest first. */
export function AdministrationPager({ label, pageIndex, shown, total, hasNext, disabled, onPrevious, onNext }: Readonly<{
  label: string;
  pageIndex: number;
  shown: number;
  total: number;
  hasNext: boolean;
  disabled?: boolean;
  onPrevious(): void;
  onNext(): void;
}>) {
  const copy = useTranslations(messages);
  const number = useAdministrationNumberFormat();
  const first = pageIndex * NOTIFICATION_ADMIN_PAGE_SIZE + 1;
  return <nav aria-label={label} className="c-list-pagination c-list-pagination--outline">
    <span className="c-list-pagination__caption">{shown === 0 ? null : copy('range', {
      first: number(first),
      last: number(first + shown - 1),
      total: number(total),
    })}</span>
    <div className="c-list-pagination__actions">
      <Button variant="outline" disabled={pageIndex === 0 || disabled} onClick={onPrevious}>{copy('previous')}</Button>
      <Button variant="outline" disabled={!hasNext || disabled} onClick={onNext}>{copy('next')}</Button>
    </div>
  </nav>;
}

/** A person's round avatar: the name's first character in the account's tone. */
export function AdministrationPersonCover({ name, toneKey, size = 'md' }: Readonly<{
  name: string;
  /** The account's stable key, e.g. its publisher ID. */
  toneKey: string;
  /** `md` in a table row, `sm` in a suggestion, `xs` in a picked chip. */
  size?: 'md' | 'sm' | 'xs';
}>) {
  return <span aria-hidden="true" className="c-admin-ident__cover c-notification-admin-cover" data-shape="round" data-size={size} data-tone={identityTone(toneKey)}>
    {Array.from(name)[0]}
  </span>;
}

/** A status with a dot; a hollow dot means none. */
export function AdministrationDot({ tone, children }: Readonly<{ tone: 'ok' | 'gold' | 'warning' | 'none'; children: ReactNode }>) {
  return <span className="c-admin-dot" data-tone={tone}>{children}</span>;
}
