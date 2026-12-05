'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { CSSProperties, ReactNode } from 'react';
import {
  BookOpen,
  Gamepad2,
  Palette,
  Shapes,
  Tags,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { PublicDirectoryQuery } from '@daoyuan/registry/domain/presentation';
import type { PackageListQueryScopeV1 } from '@daoyuan/registry/domain/contracts';
import { getWorkshopPackageTagDefinitions } from '@daoyuan/release-presentation/domain/package-tags';
import { type WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';

/** The public directory's type filters: official DLC before community MODs. */
export const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: "all_types" },
  { value: 'dlc', label: "official_dlc" },
  { value: 'mod', label: "community_mod" },
] as const satisfies readonly Readonly<{ value: PackageListQueryScopeV1['type']; label: string }>[];

/** One glyph per catalogued theme; the keyed record fails compilation when a new tag id has none. */
const TAG_ICONS = {
  story: BookOpen,
  character: UserRound,
  gameplay: Gamepad2,
  utility: Wrench,
  visual: Palette,
  other: Shapes,
} as const satisfies Record<WorkshopPackageTagId, LucideIcon>;

const tagIcons: ReadonlyMap<string, LucideIcon> = new Map(Object.entries(TAG_ICONS));

/** The all-themes row uses the tag glyph; an id without a catalogued glyph falls back to the generic one. */
function directoryTagIcon(id: string | null): LucideIcon {
  return id === null ? Tags : tagIcons.get(id) ?? Shapes;
}

export function DirectoryFilters({ query, setTag, setType, links }: Readonly<{
  links?: ReactNode;
  query: Pick<PublicDirectoryQuery, 'type' | 'tag'>;
  setTag: (tag: WorkshopPackageTagId | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const typeIndex = Math.max(0, DIRECTORY_TYPE_OPTIONS.findIndex(({ value }) => value === query.type));
  const tagOptions = [{ id: null, label: t("all_themes") }, ...getWorkshopPackageTagDefinitions(locale)];
  return (
    <aside className="c-directory-sidebar c-grid-sidebar c-grid-reflow-sidebar c-app-entrance__sidebar c-app-entrance__cascade" id="workshop-directory-sidebar" aria-label={t("directory_filters")}>
      <fieldset className="c-directory-sidebar__group">
        <legend className="c-directory-sidebar__label">{t("content_type")}</legend>
        <div
          className="c-segmented c-segmented--fill c-segmented--slide"
          style={{
            '--seg-count': DIRECTORY_TYPE_OPTIONS.length,
            '--seg-index': typeIndex,
          } as CSSProperties}
        >
          {DIRECTORY_TYPE_OPTIONS.map(({ value, label }) => (
            <label className="c-segmented__item" key={value}>
              <input className="sr-only" type="radio" name="directory-type" value={value} checked={query.type === value}
                onChange={() => setType(value)} />
              {t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="c-directory-sidebar__group">
        <legend className="c-directory-sidebar__label">{t("theme_tag_filters")}</legend>
        {query.tag !== null ? (
          <button type="button" className="c-directory-sidebar__clear" aria-label={t("clear_theme_filter")}
            onClick={() => setTag(null)}>{t("clear_filters")}</button>
        ) : null}
        <div className="c-directory-sidebar__options">
          {tagOptions.map(({ id, label }) => {
            const Icon = directoryTagIcon(id);
            return (
              <label className="c-directory-sidebar__option" key={id ?? 'all'}>
                <input className="sr-only" type="radio" name="directory-tag" value={id ?? ''} checked={query.tag === id}
                  onChange={() => setTag(id)} />
                <span className="c-directory-sidebar__glyph" aria-hidden="true"><Icon /></span>
                <span className="c-directory-sidebar__option-label">{label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {links ? <nav className="c-directory-sidebar__links" aria-label={t("workshop_shortcuts")}>{links}</nav> : null}
    </aside>
  );
}
