import 'server-only';

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntry, workshopReplacementEntries } from '@daoyuan/domain/entry-content/facts';
import { materializeWorkshopEntries } from '@daoyuan/domain/submission/materialize';
import * as Effect from 'effect/Effect';

import type { CurrentDraftSource } from './current-draft-source';
import type { DraftEntryResolver } from './section-read-query';

/** The Draft's replacements of Worldbook and Character entries, whose edits can be uploaded resources. */
export function entityReplacements({ entries }: CurrentDraftSource['draft']) {
  return Object.fromEntries(workshopReplacementEntries(entries).filter(([, entry]) => isWorkshopEntityEntry(entry)));
}

/** Reads the edits of replacements. It runs after the transaction, because uploaded edits come from storage. */
export function readReplacementEdits(
  { packageRecordId }: CurrentDraftSource,
  replacements: ReturnType<typeof entityReplacements>,
  resolve: DraftEntryResolver,
) {
  return materializeWorkshopEntries(
    replacements, CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, resolve(packageRecordId), (_, entry) => entry,
  ).pipe(Effect.map((entries) => Object.fromEntries(workshopReplacementEntries(entries))));
}
