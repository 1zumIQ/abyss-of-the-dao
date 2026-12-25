import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntrySubject } from '@daoyuan/sharing/domain';

/**
 * The one-subject reads that the Wiki answers over its service binding. Each
 * is one encoded envelope of the document's own codec, or null for a subject
 * the Wiki does not show; a read that fails rejects.
 */
export type WikiSubjectReads = Readonly<{
  /** A `datasetCharacterCodec` envelope. */
  readCharacter(version: VersionKey, name: string): Promise<unknown>;
  /** A `wikiEntryDocumentCodec` envelope. */
  readEntry(entryKind: WikiEntrySubject['entryKind'], entryId: string): Promise<unknown>;
}>;
