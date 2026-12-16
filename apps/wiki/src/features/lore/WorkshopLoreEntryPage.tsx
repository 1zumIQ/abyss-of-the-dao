'use client';

import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import { useWorkshopEntryRelease } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { LoreCatalogShell } from './LoreCatalogShell';
import { LoreEntryPage } from './LoreEntryPage';
import { useWorkshopLoreSource, type WorkshopLoreEntry, type WorkshopLoreList } from './lore-source';
import { useWorkshopLoreDirectory } from './useWorkshopLoreDirectory';

const NO_WORKSHOP_LORE: WorkshopLoreList = { source: { kind: 'workshop', packages: [] }, groups: [] };

/**
 * The page title and the reader both describe the selected edition. The
 * server renders the entry and its neighbours; the directory beside it and
 * the Workshop search load in the browser, so the stored page stays valid
 * across changes to other entries.
 */
export function WorkshopLoreEntryPage({
  workshop,
  previousEntry,
  nextEntry,
}: {
  workshop: WorkshopEntryView<'lore'>;
  previousEntry?: WorkshopLoreEntry | null;
  nextEntry?: WorkshopLoreEntry | null;
}) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  const { directory, notice, refresh } = useWorkshopLoreDirectory();
  const { source, groups } = directory ?? NO_WORKSHOP_LORE;
  const list = useWorkshopLoreSource(source);
  return (
    <CatalogSearchSessionProvider session={directory?.searchSession ?? null} refresh={refresh}>
      <LoreCatalogShell source={list} groups={groups} entryTitle={view.document.title} directoryNotice={notice}>
        <LoreEntryPage
          source={{ kind: 'workshop', workshop: view }}
          workshopRelease={release}
          previousEntry={previousEntry}
          nextEntry={nextEntry}
        />
      </LoreCatalogShell>
    </CatalogSearchSessionProvider>
  );
}
