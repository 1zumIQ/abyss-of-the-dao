'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { ReactNode } from 'react';
import { Boxes, SlidersHorizontal } from 'lucide-react';
import type { PublicDirectoryQuery } from '@daoyuan/registry/domain/presentation';
import type { PackageListQueryScopeV1 } from '@daoyuan/registry/domain/contracts';
import { getWorkshopPackageTagDefinitions } from '@daoyuan/registry/domain/package-tags';
import { type WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';

/** The public directory's type filters: official DLC before community MODs. */
export const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: "all_types" },
  { value: 'dlc', label: "official_dlc" },
  { value: 'mod', label: "community_mod" },
] as const satisfies readonly Readonly<{ value: PackageListQueryScopeV1['type']; label: string }>[];

export function DirectoryFilters({ query, setQuery, setTag, setType, links, title: suppliedTitle }: Readonly<{
  title?: string;
  links?: ReactNode;
  query: Pick<PublicDirectoryQuery, 'query' | 'type' | 'tag'>;
  setQuery: (query: string | null) => void;
  setTag: (tag: WorkshopPackageTagId | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const title = suppliedTitle ?? t("public_directory");
  const active = query.query !== null || query.type !== 'all' || query.tag !== null;
  return (
    <aside className="c-directory-sidebar c-grid-sidebar c-grid-reflow-sidebar c-app-entrance__sidebar c-app-entrance__cascade" id="workshop-directory-sidebar" aria-label={t("directory_filters")}>
      <div className="c-directory-sidebar__intro">
        <Boxes aria-hidden="true" />
        <h2>{title}</h2>
        <p>{t("official_dlc_and_community_mod")}</p>
      </div>
      <fieldset className="c-directory-sidebar__group">
        <legend>{t("content_type")}</legend>
        {DIRECTORY_TYPE_OPTIONS.map(({ value, label }) => (
          <label className="c-directory-sidebar__option" key={value}>
            <input type="radio" name="directory-type" value={value} checked={query.type === value}
              onChange={() => setType(value)} />
            <span>{t(label)}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="c-directory-sidebar__group">
        <legend>{t("theme_tags")}</legend>
        {[{ id: null, label: t("all_themes") }, ...getWorkshopPackageTagDefinitions(locale)].map(({ id, label }) => (
          <label className="c-directory-sidebar__option" key={id ?? 'all'}>
            <input type="radio" name="directory-tag" value={id ?? ''} checked={query.tag === id}
              onChange={() => setTag(id)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {active ? <button type="button" className="c-directory-sidebar__reset" onClick={() => {
        setQuery(null); setType('all'); setTag(null);
      }}><SlidersHorizontal aria-hidden="true" />{t("clear_filters")}</button> : null}
      {links ? <nav className="c-directory-sidebar__links" aria-label={t("workshop_shortcuts")}>{links}</nav> : null}
    </aside>
  );
}
