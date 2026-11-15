'use client';
import { ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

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

function DeskCover({ title, toneKey }: Readonly<{ title: string; toneKey: string }>) {
  return (
    <span aria-hidden="true" className="c-admin-ident__cover" data-tone={coverTone(toneKey)}>
      {Array.from(title)[0]}
    </span>
  );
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
