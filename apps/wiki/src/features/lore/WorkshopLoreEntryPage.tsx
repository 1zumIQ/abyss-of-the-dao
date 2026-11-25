'use client';

import { useWorkshopEntryRelease } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { LoreCatalogShell } from './LoreCatalogShell';
import { LoreEntryPage } from './LoreEntryPage';
import { useWorkshopLoreSource, type WorkshopLoreEntry, type WorkshopLoreList } from './lore-source';

/** The page title and the reader both describe the selected edition. */
export function WorkshopLoreEntryPage({
  source,
  groups,
  workshop,
  previousEntry,
  nextEntry,
}: WorkshopLoreList & {
  workshop: WorkshopEntryView<'lore'>;
  previousEntry?: WorkshopLoreEntry | null;
  nextEntry?: WorkshopLoreEntry | null;
}) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  const list = useWorkshopLoreSource(source);
  return (
    <LoreCatalogShell source={list} groups={groups} entryTitle={view.document.title}>
      <LoreEntryPage
        source={{ kind: 'workshop', workshop: view }}
        workshopRelease={release}
        previousEntry={previousEntry}
        nextEntry={nextEntry}
      />
    </LoreCatalogShell>
  );
}
