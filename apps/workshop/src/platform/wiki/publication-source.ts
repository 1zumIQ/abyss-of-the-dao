import 'server-only';

import type { WikiPublicationSelections } from '@daoyuan/wiki-authoring/publication';
import { readWikiPublicationSelections } from '@daoyuan/wiki-authoring/server/publication-source';

import { withWorkshopDb } from '@/platform/database';

/** One consistent snapshot of what the Wiki publication projects. */
export function readWorkshopWikiPublicationSelections(): Promise<WikiPublicationSelections> {
  return withWorkshopDb(readWikiPublicationSelections);
}
