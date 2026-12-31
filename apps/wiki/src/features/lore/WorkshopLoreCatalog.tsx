'use client';

import { useMemo } from 'react';
import { LoreCatalogShell } from './LoreCatalogShell';
import { LoreCategoryPage, LoreIndexPage } from './LoreDirectoryPages';
import { useSeedWorkshopLoreDirectory } from './useWorkshopLoreDirectory';
import {
  listedLoreGroups,
  useLoreLocation,
  useWorkshopLoreSource,
  type WorkshopLoreList,
} from './lore-source';

/**
 * The Lore pages over every public Workshop Lore entry: `/vws/lore`,
 * the overview or the category `?category=` names, of the package
 * `?package=` names, both read in the browser.
 */
export function WorkshopLoreCatalog({
  source: listSource,
  groups,
}: WorkshopLoreList) {
  useSeedWorkshopLoreDirectory({ source: listSource, groups });
  const source = useWorkshopLoreSource(listSource);
  const listedGroups = useMemo(() => listedLoreGroups(source, groups), [groups, source]);
  const { category } = useLoreLocation(source, listedGroups);
  const categoryGroup = listedGroups.find((group) => group.category === category);

  return (
    <LoreCatalogShell source={source} groups={groups}>
      {categoryGroup ? (
        <LoreCategoryPage source={source} category={categoryGroup.category} entries={categoryGroup.entries} />
      ) : (
        <LoreIndexPage source={source} groups={listedGroups} />
      )}
    </LoreCatalogShell>
  );
}
