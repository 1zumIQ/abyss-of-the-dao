'use client';
import type { Route } from 'next';
import { useId, type ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import './administration-list.css';

/** List toolbar: filters apply as soon as one is picked; the URL holds the state. */
export function AdministrationToolbar({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="c-admin-toolbar">{children}</div>;
}

/** One filter as a segmented row of links; picking an option replaces the URL and keeps the scroll position. */
export function AdministrationFilter<Value extends string>({
  label,
  value,
  options,
}: Readonly<{
  label: string;
  value: Value;
  options: readonly Readonly<{ value: Value; label: string; href: Route }>[];
}>) {
  const labelId = useId();
  return (
    <div className="c-admin-filter">
      <span className="c-admin-filter__label" id={labelId}>{label}</span>
      <div aria-labelledby={labelId} className="c-segmented" role="group">
        {options.map((option) => (
          <NavigationLink
            key={option.value}
            aria-current={option.value === value ? 'page' : undefined}
            className="c-segmented__item"
            href={option.href}
            replace
            scroll={false}
          >
            {option.label}
          </NavigationLink>
        ))}
      </div>
    </div>
  );
}

const identityTones = ['gold', 'jade', 'ink'] as const;

/** A stable avatar tone per key, so one account keeps its colour on every list. */
function identityTone(key: string): (typeof identityTones)[number] {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return identityTones[hash % identityTones.length]!;
}

/** Identity cell: an avatar, a title that names the account or work and links to it, one line of context. */
export function AdministrationIdentity({
  title,
  href,
  context,
  toneKey,
}: Readonly<{
  title: string;
  href: Route;
  context: ReactNode;
  toneKey: string;
}>) {
  return (
    <div className="c-admin-ident">
      <span aria-hidden="true" className="c-admin-ident__cover" data-tone={identityTone(toneKey)}>
        {Array.from(title)[0]}
      </span>
      <div className="c-admin-ident__text">
        <NavigationLink className="c-admin-ident__title" href={href}>{title}</NavigationLink>
        <span className="c-admin-ident__sub">{context}</span>
      </div>
    </div>
  );
}
