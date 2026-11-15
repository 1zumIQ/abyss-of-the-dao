'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { reviewDeskViewPath, type ReviewDeskView } from '@daoyuan/review/ui/routes';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { messages } from './messages';

/*
 * The desk's lists in the administration list vocabulary: a table on wider screens and stacked
 * rows on phones, rows headed by a work's cover and title. The shared administration list
 * components are not package entries, so these keep their markup and the shared frame's styles.
 */

const coverTones = ['gold', 'jade', 'ink'] as const;

/** A stable cover tone per work, so one work keeps its colour on every list. */
function coverTone(key: string): (typeof coverTones)[number] {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return coverTones[hash % coverTones.length]!;
}

function DeskCover({ title, toneKey, round = false }: Readonly<{ title: string; toneKey: string; round?: boolean }>) {
  return (
    <span
      aria-hidden="true"
      className="c-admin-ident__cover"
      data-shape={round ? 'round' : undefined}
      data-tone={coverTone(toneKey)}
    >
      {Array.from(title)[0]}
    </span>
  );
}

/** An account's round avatar: the first character of its name, in a stable tone. */
export function DeskAvatar({ name, toneKey }: Readonly<{ name: string; toneKey: string }>) {
  return <DeskCover round title={name} toneKey={toneKey} />;
}

/** A work as a row names it: its cover, its title (a link when it has a page) and one line of context. */
export function DeskWork({
  title,
  toneKey,
  href,
  context,
}: Readonly<{ title: string; toneKey: string; href?: Route; context: ReactNode }>) {
  return (
    <div className="c-admin-ident">
      <DeskCover title={title} toneKey={toneKey} />
      <div className="c-admin-ident__text">
        {href
          ? <NavigationLink className="c-admin-ident__title" href={href}>{title}</NavigationLink>
          : <span className="c-admin-ident__title">{title}</span>}
        <span className="c-admin-ident__sub">{context}</span>
      </div>
    </div>
  );
}

/** Both forms render and CSS shows one, so each keeps its own semantics. */
export function DeskList({
  label,
  table,
  rows,
}: Readonly<{ label: string; table: ReactNode; rows: ReactNode }>) {
  return (
    <div className="c-admin-list">
      <div className="c-admin-table">{table}</div>
      <ul aria-label={label} className="c-admin-stack">{rows}</ul>
    </div>
  );
}

/**
 * The desk's tabs, as links so each is a page of its own; the current one is marked and a tab may
 * carry a count or a note beside its label. The type filter carries over between tabs.
 */
export function DeskTabs({
  view,
  packageType,
  waitingCount,
}: Readonly<{
  view: ReviewDeskView;
  packageType: 'all' | WorkshopPackageType;
  waitingCount?: number;
}>) {
  const translateCopy = useTranslations(messages);
  const tabs: readonly Readonly<{ view: ReviewDeskView; label: string; note?: string; attention?: boolean }>[] = [
    {
      view: 'waiting',
      label: translateCopy('desktabs.waiting'),
      ...(waitingCount === undefined ? {} : { note: String(waitingCount), attention: waitingCount > 0 }),
    },
    { view: 'publishing', label: translateCopy('desktabs.publishing') },
    { view: 'decided', label: translateCopy('desktabs.decided'), note: translateCopy('desktabs.lastThirtyDays') },
  ];
  return (
    <nav aria-label={translateCopy('desktabs.reviewDesk')} className="c-admin-detail-tabs">
      {tabs.map((tab) => (
        <NavigationLink
          aria-current={tab.view === view ? 'page' : undefined}
          href={reviewDeskViewPath(tab.view, packageType)}
          key={tab.view}
        >
          {tab.label}
          {tab.note === undefined ? null : (
            <span className="c-admin-detail-tabs__count" data-tone={tab.attention ? 'attention' : undefined}>
              {tab.note}
            </span>
          )}
        </NavigationLink>
      ))}
    </nav>
  );
}

/**
 * The type filter over the types the viewer reviews: a reviewer is offered MOD only, an
 * administrator MOD and DLC. A filter is a view of the list, not a page of its own, so Back
 * leaves the desk.
 */
export function DeskTypeFilter({
  allowedPackageTypes,
  packageType,
  hrefFor,
}: Readonly<{
  allowedPackageTypes: readonly WorkshopPackageType[];
  packageType: 'all' | WorkshopPackageType;
  hrefFor: (packageType: 'all' | WorkshopPackageType) => Route;
}>) {
  const translateCopy = useTranslations(messages);
  const typeLabels = Object.freeze({
    dlc: translateCopy('typelabels.officialDlc'),
    mod: translateCopy('typelabels.communityMod'),
  });
  return (
    <nav aria-label={translateCopy('reviewqueue.reviewTypeFilter')} className="c-segmented">
      {(['all', ...allowedPackageTypes] as const).map((type) => (
        <NavigationLink
          aria-current={packageType === type ? 'page' : undefined}
          className="c-segmented__item"
          href={hrefFor(type)}
          key={type}
          replace
        >
          {type === 'all' ? translateCopy('reviewqueue.all') : typeLabels[type]}
        </NavigationLink>
      ))}
    </nav>
  );
}

/** A row on phones: the work, one line of context and its state; the whole row opens its page. */
export function DeskStackRow({
  title,
  toneKey,
  href,
  context,
  end,
}: Readonly<{ title: string; toneKey: string; href: Route; context: ReactNode; end: ReactNode }>) {
  return (
    <li>
      <NavigationLink className="c-admin-stack__row" href={href}>
        <DeskCover title={title} toneKey={toneKey} />
        <span className="c-admin-stack__main">
          <span className="c-admin-ident__title">{title}</span>
          <span className="c-admin-ident__sub">{context}</span>
        </span>
        <span className="c-admin-stack__end">
          {end}
          <ChevronRight aria-hidden="true" className="c-admin-stack__chevron" />
        </span>
      </NavigationLink>
    </li>
  );
}
