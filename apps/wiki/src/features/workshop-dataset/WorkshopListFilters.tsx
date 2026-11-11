'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { CharacterFilterSheet, CheckboxGroup, MobileChoices } from '@/features/gallery/components/FilterPanel';
import {
  CHARACTER_FILTER_UNKNOWN,
  selectedCharacterFilterOptions,
  type CharacterFilterGroup,
  type CharacterFilterSelections,
} from '@/shared/character/character-filters';
import { messages as characterMessages } from '@/shared/character/messages';

import { messages } from './messages';
import type { WorkshopPackageView } from './projection';

/**
 * One filter of a Workshop list: a package, a Lore category, or a character
 * facet or extra. A group without a selection has every option selected.
 */
export type WorkshopFilterGroup = Readonly<{
  key: string;
  title: string;
  options: readonly string[];
  optionLabel?: (value: string) => string;
}>;

const PACKAGE_GROUP_KEY = 'package';
const NO_SELECTIONS: CharacterFilterSelections = new Map();

/** Whether a value passes a group; a list without the group passes every value. */
export function matchesWorkshopFilter(
  group: WorkshopFilterGroup | null,
  selections: CharacterFilterSelections,
  value: string,
): boolean {
  return group === null || selectedCharacterFilterOptions(group, selections).has(value);
}

/**
 * The package filter of a list: its packages by title. A list of fewer than
 * two packages has none, since it would separate nothing.
 */
export function usePackageFilterGroup(packages: readonly WorkshopPackageView[]): WorkshopFilterGroup | null {
  const t = useTranslations(messages);
  if (packages.length < 2) return null;
  const titles = new Map(packages.map(({ packageId, title }) => [packageId, title]));
  return {
    key: PACKAGE_GROUP_KEY,
    title: t('package'),
    options: packages.map(({ packageId }) => packageId),
    optionLabel: (packageId) => titles.get(packageId) ?? packageId,
  };
}

const subscribeToNothing = () => () => undefined;
const packageOfLocation = () => new URLSearchParams(window.location.search).get(WORKSHOP_LIST_PACKAGE_PARAM);
const packageOfServer = () => null;

/**
 * A list's filter selections. Until the reader chooses, a `?package=` the
 * list's packages include preselects that package. It is read in the
 * browser: the stored page is the same for every query, and the server
 * renders without one. An unknown value is ignored.
 */
export function useWorkshopListSelections(packages: readonly WorkshopPackageView[]) {
  const linked = useSyncExternalStore(subscribeToNothing, packageOfLocation, packageOfServer);
  const preselected = linked !== null && packages.some(({ packageId }) => packageId === linked) ? linked : null;
  const initial = useMemo<CharacterFilterSelections>(
    () => (preselected === null ? NO_SELECTIONS : new Map([[PACKAGE_GROUP_KEY, new Set([preselected])]])),
    [preselected],
  );
  const [chosen, setChosen] = useState<CharacterFilterSelections | null>(null);
  const selections = chosen ?? initial;
  return {
    selections,
    /** Selects options of a group; a package change also drops `dependent` groups' selections. */
    select(key: string, selected: ReadonlySet<string>, dependent: readonly string[] = []) {
      setChosen((previous) => {
        const next = new Map(previous ?? selections).set(key, selected);
        if (key === PACKAGE_GROUP_KEY) for (const group of dependent) next.delete(group);
        return next;
      });
    },
    reset: () => setChosen(NO_SELECTIONS),
  };
}

/** A character group's title and option labels: a facet by its character label, an extra by its own name. */
export function useCharacterFilterGroups(groups: readonly CharacterFilterGroup[]): readonly WorkshopFilterGroup[] {
  const t = useTranslations(characterMessages);
  const option = (value: string) => (value === CHARACTER_FILTER_UNKNOWN ? t('unknown') : value);
  return groups.map((group) => ({
    key: group.key,
    title: group.source.kind === 'facet' ? t(group.source.field) : group.source.name,
    options: group.options,
    optionLabel: option,
  }));
}

type GroupControlsProps = Readonly<{
  groups: readonly WorkshopFilterGroup[];
  selections: CharacterFilterSelections;
  onSelectionChange: (key: string, selected: ReadonlySet<string>) => void;
}>;

/** Wide screens: the builtin gallery's checkbox groups above the list. */
export function WorkshopFilterGroups({ groups, selections, onSelectionChange }: GroupControlsProps) {
  const t = useTranslations(messages);
  return (
    <section className="c-workshop-dataset__filters" aria-label={t('filters')}>
      {groups.map((group, index) => (
        <CheckboxGroup
          key={group.key}
          title={group.title}
          values={group.options}
          selected={selectedCharacterFilterOptions(group, selections)}
          onChange={(selected) => onSelectionChange(group.key, selected)}
          idPrefix={`workshop-filter-${index}`}
          optionLabel={group.optionLabel}
        />
      ))}
    </section>
  );
}

/** Narrow screens: a toolbar button opening the builtin gallery's filter sheet. */
export function WorkshopFilterSheet({
  groups,
  selections,
  onSelectionChange,
  title,
  resultStatusLabel,
  activeCount,
  resultCount,
  totalCount,
  canReset,
  onReset,
}: GroupControlsProps & Readonly<{
  /** The sheet's title and result status; the character filter sheet's own when left out. */
  title?: string;
  resultStatusLabel?: string;
  activeCount: number;
  resultCount: number;
  totalCount: number;
  canReset: boolean;
  onReset: () => void;
}>) {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="c-workshop-dataset__filters-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
        {t('filters')}
        {activeCount > 0 ? <Badge variant="secondary">{activeCount}</Badge> : null}
      </Button>
      <CharacterFilterSheet
        open={open}
        onOpenChange={setOpen}
        title={title}
        resultStatusLabel={resultStatusLabel}
        resultCount={resultCount}
        totalCount={totalCount}
        canReset={canReset}
        onReset={onReset}
      >
        <div className="c-gallery-filter-controls__panel">
          {groups.map((group) => (
            <MobileChoices
              key={group.key}
              label={group.title}
              values={group.options}
              selected={selectedCharacterFilterOptions(group, selections)}
              onChange={(selected) => onSelectionChange(group.key, selected)}
              optionLabel={group.optionLabel}
            />
          ))}
        </div>
      </CharacterFilterSheet>
    </>
  );
}
