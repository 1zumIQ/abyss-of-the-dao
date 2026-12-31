import { cardSourceLocators } from '@daoyuan/domain/card-manifest';
import {
  observeTavernHelperScriptTreesV1,
  readTavernHelperCharacterScriptCollectionV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import { workshopTavernObservableHashPayloadV1 } from '@daoyuan/domain/tavern';
import {
  projectWorkshopDymodRegexObservableV1,
  projectWorkshopDymodWorldbookObservableV1,
} from '@daoyuan/rules/tavern-projection';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';

/**
 * The records of a registered card source (`source.json`) that CardManifest
 * source bindings name, and the exact inputs their hashes are computed over.
 * The manifest builder and the reader of registered card source originals
 * share them, so a binding the builder states is the binding the reader
 * verifies. Hashing itself stays with each runtime.
 */

const sourceWorldbookEntrySchema = z.looseObject({
  id: cardSourceLocators.worldbook.shape.sourceId,
  comment: z.string(),
  enabled: z.boolean(),
});

const sourceRegexEntrySchema = z.looseObject({
  id: cardSourceLocators.regex.shape.sourceId,
  scriptName: z.string(),
  disabled: z.boolean(),
});

export const cardSourceJsonSchema = z.looseObject({
  data: z.looseObject({
    name: z.string(),
    character_book: z.looseObject({
      entries: z.array(sourceWorldbookEntrySchema),
    }),
    extensions: z.looseObject({
      regex_scripts: z.array(sourceRegexEntrySchema),
    }),
  }),
});

export type CardSourceJson = z.infer<typeof cardSourceJsonSchema>;
export type SourceWorldbookEntry = z.infer<typeof sourceWorldbookEntrySchema>;
export type SourceRegexEntry = z.infer<typeof sourceRegexEntrySchema>;

/**
 * The character scripts of a card source as Tavern Helper loads them, in
 * collection order, or null when the collection is unreadable. Folders only
 * occupy the collection and are not scripts.
 */
export function observeCardSourceScripts(
  source: CardSourceJson,
): readonly WorkshopTavernObservedScriptV1[] | null {
  const trees = observeTavernHelperScriptTreesV1(
    readTavernHelperCharacterScriptCollectionV1(source.data.extensions),
  );
  return trees?.flatMap((item) => item.kind === 'script' ? [item.script] : []) ?? null;
}

/**
 * What a binding's `contentHash` digests: the RFC 8785 JCS form of the exact
 * source record, or of the whole card for the manifest's source descriptor.
 * Throws when the value is not representable as JCS JSON.
 */
export function canonicalCardSourceRecord(sourceRecord: Readonly<Record<string, unknown>>): string {
  return canonicalizeJson(sourceRecord);
}

/**
 * What a binding's `tavernObservableHash` digests: the behavior the
 * normalized Tavern reader observes in a Worldbook or Regex record or body.
 * Throws when the record cannot be projected to Tavern observable content.
 */
export function canonicalCardSourceTavernObservable(
  sourceType: 'worldbook' | 'regex',
  sourceRecord: Readonly<Record<string, unknown>>,
): string {
  const entry = sourceType === 'worldbook'
    ? projectWorkshopDymodWorldbookObservableV1(sourceRecord)
    : projectWorkshopDymodRegexObservableV1(sourceRecord);
  return canonicalizeJson(workshopTavernObservableHashPayloadV1(entry));
}
