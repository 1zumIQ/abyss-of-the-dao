'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { ChevronDown } from 'lucide-react';
import type { Route } from 'next';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { useCallback, useMemo } from 'react';

import {
  WIKI_ADMINISTRATION_PAGE_SIZE,
  wikiPackageEntriesFilterSchema,
  wikiQueueSchema,
  type WikiQueue,
  type WikiQueueFilter,
  type WikiQueueView,
} from '@daoyuan/workshop-administration/domain';
import {
  wikiAdministrationRoute,
  wikiRunsAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';

import { AdministrationDetailTabs } from '../administration-detail';
import { AdministrationFilter } from '../administration-list';
import { shownManagementCount } from '../administration-navigation';
import { messages } from './messages';

/** Formats a count in the page's locale. */
export function useWikiNumber(): (value: number) => string {
  const { locale } = useLocale();
  return useMemo(() => new Intl.NumberFormat(locale).format, [locale]);
}

/**
 * A Wiki list's pager caption: which rows of how many this page shows, newest first. A page a
 * shared link opened on doesn't know the pages before it, so it names the page size instead.
 */
export function wikiPageCaption({
  fallback,
  index,
  number,
  range,
  shown,
  total,
}: Readonly<{
  fallback: string;
  /** The page's place from the first page, or null when unknown. */
  index: number | null;
  number: (value: number) => string;
  range: (values: Readonly<{ first: string; last: string; total: string }>) => string;
  shown: number;
  total: number;
}>): string {
  if (index === null || shown === 0) return fallback;
  const first = index * WIKI_ADMINISTRATION_PAGE_SIZE + 1;
  return range({ first: number(first), last: number(first + shown - 1), total: number(total) });
}

/** Queues that wait for someone; their counts take the attention tone. */
const ATTENTION_QUEUES: ReadonlySet<WikiQueue> = new Set(['unreviewed', 'missing']);

/**
 * The Wiki destination's tabs: each queue with its count under the current filters, then the
 * generation runs with the failures nobody retried.
 */
export function WikiTabs({
  counts,
  current,
  failedRuns,
  filter,
}: Readonly<{
  counts: WikiQueueView['counts'];
  current: WikiQueue | 'runs';
  failedRuns: number;
  /** The queue filters a tab keeps; the runs tab keeps none. */
  filter: Omit<WikiQueueFilter, 'queue'>;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const number = useWikiNumber();
  return (
    <AdministrationDetailTabs
      label={t('wiki.tabs')}
      tabs={[
        ...wikiQueueSchema.options.map((queue) => ({
          href: wikiAdministrationRoute({ ...filter, queue }),
          label: t(`wiki.queue.${queue}`),
          count: number(counts[queue]),
          attention: ATTENTION_QUEUES.has(queue) && counts[queue] > 0,
          current: current === queue,
        })),
        {
          href: wikiRunsAdministrationRoute(),
          label: t('wiki.queue.runs'),
          ...(failedRuns > 0 ? { count: t('wiki.runsFailed', { count: shownManagementCount(failedRuns, locale) }), attention: true } : {}),
          current: current === 'runs',
        },
      ]}
    />
  );
}

type WikiKindFilterValue = WikiQueueFilter['kind'];

const WIKI_KIND_FILTER_VALUES = wikiPackageEntriesFilterSchema.shape.kind.unwrap().options;

/** The Kind filter of a queue and of a work's entries. */
export function WikiKindFilter({ hrefFor, value }: Readonly<{
  hrefFor: (value: WikiKindFilterValue) => Route;
  value: WikiKindFilterValue;
}>) {
  const t = useTranslations(messages);
  return (
    <AdministrationFilter
      label={t('packages.kind')}
      options={WIKI_KIND_FILTER_VALUES.map((kind) => ({
        value: kind,
        label: t(kind === 'all' ? 'packages.all' : `kind.${kind}`),
        href: hrefFor(kind),
      }))}
      value={value}
    />
  );
}

/** A filter chip whose menu picks one value and replaces the URL; gold while it narrows the list. */
export function WikiChipFilter<Value extends string>({
  hrefFor,
  label,
  options,
  value,
}: Readonly<{
  hrefFor: (value: Value) => Route;
  label: string;
  options: readonly Readonly<{ value: Value; label: string }>[];
  value: Value;
}>) {
  const router = usePageRouter();
  const current = options.find((option) => option.value === value) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-haspopup="listbox"
          className="c-admin-chip"
          data-active={value !== options[0]?.value}
          type="button"
        >
          {label}: <span>{current?.label}</span><ChevronDown aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="c-admin-menu" collisionPadding={12} data-scroll="true">
        <DropdownMenuRadioGroup
          onValueChange={(next) => router.replace(hrefFor(next as Value), { scroll: false })}
          value={value}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function isMessageKey(key: string): key is keyof typeof messages.en {
  return Object.hasOwn(messages.en, key);
}

/** Why the generation core skipped or failed an entry, in words; an unknown code shows as itself. */
export function useWikiReason(): (reason: string | null) => string | null {
  const t = useTranslations(messages);
  return useCallback((reason: string | null) => {
    if (reason === null) return null;
    const key = `wiki.reason.${reason}`;
    return isMessageKey(key) ? t(key) : reason;
  }, [t]);
}
