import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';

/**
 * Ways the Tavern Helper scripts SillyTavern loaded for the current card can
 * differ from the card's stored collection, beyond the state running scripts
 * rewrite (`data`, `info`, button lists), which never counts:
 *
 * - `item-count`, `item-order`, `item-identity`: top-level items, identified
 *   by kind and ID, differ in number, order, or exist on one side only;
 * - `item-unparseable`: Tavern Helper's own parse rejects one side of an item
 *   whose stored and loaded values differ;
 * - `enabled`, `name`, `content`, `button-enabled`, `export-with`: that field
 *   of a script differs, at the top level or in a folder;
 * - `folder-members`: a folder holds different scripts;
 * - `unclassified`: the collections differ in a way none of the above names.
 *
 * Classes are added, never renamed or repurposed.
 */
export const CHARACTER_SCRIPT_DIFFERENCES = [
  'item-count',
  'item-order',
  'item-identity',
  'item-unparseable',
  'enabled',
  'name',
  'content',
  'button-enabled',
  'export-with',
  'folder-members',
  'unclassified',
] as const;

export type CharacterScriptDifference = typeof CHARACTER_SCRIPT_DIFFERENCES[number];

/**
 * How the loaded scripts compare with the stored collection, in counts and
 * difference classes only: never a script's source, name or ID. `loaded` is
 * `compared` when the loaded collection was read, `missing` when SillyTavern
 * holds only the card's list fields (a lazily loaded card), and `invalid`
 * when Tavern Helper cannot load the field or SillyTavern cannot store it as
 * JSON. Item counts and differences describe a compared collection.
 * `helperSavesCurrentCard` is false when the installed Tavern Helper saves
 * this card into another file (before 4.11.0 it saves to `<name>.png`), and
 * absent when its version is unknown.
 *
 * The owner bridge returns it with each durable script capture. Bootstrap
 * closures and controllers can come from different releases: an older bridge
 * omits it, an older adapter drops it, and a newer shape this reader cannot
 * decode is dropped rather than failing the capture. It is Console and Sentry
 * evidence only, never sent on the Tavern wire.
 */
export const characterScriptSynchronizationSchema = z.object({
  loaded: z.enum(['compared', 'missing', 'invalid']),
  storedItemCount: z.number().int().nonnegative(),
  loadedItemCount: z.number().int().nonnegative().optional(),
  differingItemCount: z.number().int().nonnegative().optional(),
  differences: z.array(z.enum(CHARACTER_SCRIPT_DIFFERENCES))
    .max(CHARACTER_SCRIPT_DIFFERENCES.length)
    .optional(),
  helperSavesCurrentCard: z.boolean().optional(),
});

export type CharacterScriptSynchronization = ReadonlyData<
  z.infer<typeof characterScriptSynchronizationSchema>
>;
