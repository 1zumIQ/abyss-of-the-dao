import 'server-only';

import type { WikiPublicationSelections } from '@daoyuan/wiki-authoring/publication';
import {
  readWikiPublicationFingerprint,
  readWikiPublicationSelections,
} from '@daoyuan/wiki-authoring/server/publication-source';

import { withWorkshopDb } from '@/platform/database';

/** The fingerprint of what the Wiki publication projects, read without any document. */
export function readWorkshopWikiPublicationFingerprint(): Promise<string> {
  return withWorkshopDb(readWikiPublicationFingerprint);
}

/** One consistent snapshot of what the Wiki publication projects. */
export function readWorkshopWikiPublicationSelections(): Promise<WikiPublicationSelections> {
  return withWorkshopDb(readWikiPublicationSelections);
}
