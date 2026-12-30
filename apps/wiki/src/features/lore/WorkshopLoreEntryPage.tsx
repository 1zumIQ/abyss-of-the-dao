'use client';

import type { RenderedMarkdownBody } from '@daoyuan/term-popover/markdown';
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
  body,
  previousEntry,
  nextEntry,
}: {
  workshop: WorkshopEntryView<'lore'>;
  /** The body its page rendered, of the release the page opens with. */
  body: RenderedMarkdownBody;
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
          body={view === workshop ? body : undefined}
          workshopRelease={release}
          previousEntry={previousEntry}
          nextEntry={nextEntry}
        />
      </LoreCatalogShell>
    </CatalogSearchSessionProvider>
  );
}
