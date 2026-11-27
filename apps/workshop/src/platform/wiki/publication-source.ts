import 'server-only';

import { publishWikiCatalog, type WikiPublishedDatasets } from '@daoyuan/wiki-authoring/publication';
import {
  readWikiPublicationEntries,
  readWikiPublicationSelections,
} from '@daoyuan/wiki-authoring/server/publication-source';

import { withWorkshopDb } from '@/platform/database';

/** Share a connection across document batches. Only selection metadata needs a snapshot transaction. */
export function publishWorkshopWikiCatalog(datasets: WikiPublishedDatasets) {
  return withWorkshopDb(database => publishWikiCatalog({
    ...datasets,
    readSelections: () => readWikiPublicationSelections(database),
    readEntries: entries => readWikiPublicationEntries(database, entries),
  }));
}
