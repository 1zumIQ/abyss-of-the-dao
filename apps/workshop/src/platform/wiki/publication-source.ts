import 'server-only';

import { publishWikiCatalog, type WikiPublishedDatasets } from '@daoyuan/wiki-authoring/publication';
import {
  readWikiPublicationEntries,
  readWikiPublicationSelections,
} from '@daoyuan/wiki-authoring/server/publication-source';

import { withWorkshopDb } from '@/platform/database';

/**
 * Share a connection across document batches. Only selection metadata needs a
 * snapshot transaction. With `packageIds` the run reads only those packages'
 * selections when the served catalog lets it carry the others.
 */
export function publishWorkshopWikiCatalog(datasets: WikiPublishedDatasets, packageIds?: readonly string[]) {
  return withWorkshopDb(database => publishWikiCatalog({
    ...datasets,
    ...(packageIds === undefined ? {} : { packageIds }),
    readSelections: (scope) => readWikiPublicationSelections(database, scope),
    readEntries: entries => readWikiPublicationEntries(database, entries),
  }));
}
