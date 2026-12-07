/** Other cards' saved Workshop links for installation maintenance. */
import { z } from 'zod';
import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';

import { readAbortReason, WorkshopTavernHostError } from '../host-operations/errors';
import type { TavernFrame } from '../host-operations/tavern-frame';
import {
  workshopTavernCharacterIdSchema,
  workshopTavernWorldbookNameSchema,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  workshopTavernCharacterLinkKey,
} from '../domain';
import { isRecord, projectPersistedCharacterLinks, readPersistedCharacter, type PersistedSettingsReader } from './owner-host';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';

// The Tavern host decodes the request again at its own trust boundary.
const characterLinksRequestSchema = z.object({
  characterIds: z.array(workshopTavernCharacterIdSchema)
    .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
  signal: z.custom<AbortSignal>((value) => (
    isRecord(value) && typeof value.aborted === 'boolean'
  )).optional(),
});

/**
 * Every card's Workshop links: additional links from persisted settings and
 * primary links from the characters, which also name the cards. Lists
 * each card with a Workshop link and each requested character ID; only
 * Workshop-prefixed names leave the owner. Incomplete cards are read from
 * persistence once; an unreadable or malformed primary link leaves partial coverage.
 */
export async function describeWorkshopCharacterLinks(
  frame: TavernFrame,
  input: unknown,
  readSettings: PersistedSettingsReader,
  readCharacter = (avatar: string, signal?: AbortSignal) => readPersistedCharacter(frame, avatar, signal),
  readRoster = (signal?: AbortSignal) => frame.fetchCharacters({ signal }),
): Promise<unknown> {
  const { characterIds, signal } = characterLinksRequestSchema.parse(input);
  // The caller bounds the read and aborts it through `signal`. A read scope
  // shares its settings read with the scan that asked for these links.
  let diagnostic: WorkshopTavernFailureDiagnostic | undefined;
  const describeFailure = (error: unknown): WorkshopTavernFailureDiagnostic => ({
    stage: 'ownership-scan',
    field: 'worldbook-bindings',
    ...diagnoseTavernHostFailure(error),
  });
  let records: ReturnType<typeof projectPersistedCharacterLinks> = [];
  try {
    records = projectPersistedCharacterLinks(await readSettings(signal));
  } catch (error) {
    diagnostic = describeFailure(error);
  }
  if (signal?.aborted) throw readAbortReason(signal);
  const loaded = new Map<string, Readonly<{ characterId: string; displayName: string | null }>>();
  const linkedNames = new Map<string, string[]>();
  const link = (characterKey: string, worldbookName: string) => {
    if (!worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) return;
    linkedNames.set(characterKey, [...linkedNames.get(characterKey) ?? [], worldbookName]);
  };
  for (const { characterKey, worldbookNames } of records) {
    for (const name of worldbookNames) link(characterKey, name);
  }
  const limit = WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards;
  const invalid = () => {
    diagnostic ??= { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'character-response-invalid' };
  };
  const candidates = new Map<string, { displayName: string | null; primary: string | null | undefined }>();
  function discover(row: unknown, durable: boolean) {
    const avatar = isRecord(row) ? row.avatar : undefined;
    if (!isRecord(row) || typeof avatar !== 'string' || !workshopTavernCharacterIdSchema.safeParse(avatar).success) {
      invalid();
      return;
    }
    if (candidates.has(avatar)) return;
    candidates.set(avatar, {
      displayName: typeof row.name === 'string' && row.name.length <= WORKSHOP_TAVERN_READ_LIMITS.name ? row.name : null,
      primary: durable ? readCharacterPrimaryWorldbook(row) : undefined,
    });
  }

  try {
    const roster = await readRoster(signal);
    if (!Array.isArray(roster)) invalid();
    else for (const row of roster) discover(row, true);
  } catch (error) {
    diagnostic ??= describeFailure(error);
  }
  if (signal?.aborted) throw readAbortReason(signal);
  // Stock filters cards it failed to process out of /all. A known page avatar
  // missing there still needs an addressed, durable read.
  const { characters } = frame.readCharacters();
  if (Array.isArray(characters) || isRecord(characters)) {
    for (const row of Object.values(characters)) discover(row, false);
  }
  const missing = [...candidates].filter(([, card]) => card.primary === undefined);
  const concurrency = 4;
  if (missing.length > limit) {
    diagnostic ??= { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'size-limit-exceeded' };
  }
  const fallback = missing.slice(0, limit);
  for (let i = 0; i < fallback.length; i += concurrency) {
    await Promise.all(fallback.slice(i, i + concurrency).map(async ([avatar, card]) => {
      if (signal?.aborted) throw readAbortReason(signal);
      try {
        const row = await readCharacter(avatar, signal);
        if (!isRecord(row) || row.shallow === true || (row.avatar !== undefined && row.avatar !== avatar)) {
          throw new WorkshopTavernHostError('character-response-invalid', 'Unexpected character readback');
        }
        card.primary = readCharacterPrimaryWorldbook(row);
        if (card.primary === undefined) invalid();
        if (typeof row.name === 'string' && row.name.length <= WORKSHOP_TAVERN_READ_LIMITS.name) card.displayName = row.name;
      } catch (error) {
        diagnostic ??= describeFailure(error);
      }
    }));
    if (signal?.aborted) throw readAbortReason(signal);
  }
  for (const [avatar, { displayName, primary }] of candidates) {
    const key = workshopTavernCharacterLinkKey(avatar);
    if (loaded.has(key)) invalid();
    else loaded.set(key, { characterId: avatar, displayName });
    if (typeof primary === 'string') link(key, primary);
  }
  const card = (characterKey: string, worldbookNames: readonly string[]) => ({
    characterKey,
    characterId: loaded.get(characterKey)?.characterId ?? null,
    displayName: loaded.get(characterKey)?.displayName ?? null,
    worldbookNames: [...new Set(worldbookNames)],
  });
  const linked = [...linkedNames].map(([characterKey, worldbookNames]) => card(characterKey, worldbookNames));
  const listedLinks = linked.slice(0, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards);
  const listed = new Set(listedLinks.map(({ characterKey }) => characterKey));
  const requested = [...new Set(characterIds.map(workshopTavernCharacterLinkKey))]
    .filter((key) => !listed.has(key))
    .map((key) => card(key, linkedNames.get(key) ?? []));
  if (linked.length > WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards) {
    diagnostic ??= { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'size-limit-exceeded' };
  }
  return {
    cards: [...listedLinks, ...requested],
    complete: diagnostic === undefined,
    ...(diagnostic === undefined ? {} : { diagnostic }),
  };
}

/**
 * A card's primary Worldbook, `null` when it has none, or `undefined`
 * when the card is not fully loaded or its value is malformed.
 */
function readCharacterPrimaryWorldbook(character: unknown): string | null | undefined {
  if (!isRecord(character) || !isRecord(character.data)) return undefined;
  const extensions = character.data.extensions;
  if (extensions === undefined) return character.shallow === true ? undefined : null;
  if (!isRecord(extensions)) return undefined;
  const primary = extensions.world;
  if (primary === undefined && character.shallow === true) return undefined;
  if (primary === undefined || primary === null || primary === '') return null;
  const parsed = workshopTavernWorldbookNameSchema.safeParse(primary);
  return parsed.success ? parsed.data : undefined;
}
