/** Other cards' saved Workshop links for installation maintenance. */
import { z } from 'zod';
import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';

import { readAbortReason } from '../host-operations/errors';
import type { TavernFrame } from '../host-operations/tavern-frame';
import {
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  workshopTavernCharacterLinkKey,
} from '../domain';
import { isRecord, projectPersistedCharacterLinks, readPersistedCharacter, type PersistedSettingsReader } from './owner-host';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';

// The Tavern host decodes the request again at its own trust boundary.
const characterLinksRequestSchema = z.object({
  characterIds: z.array(z.string().min(1).max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId))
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
  const { characters } = frame.readCharacters();
  const loaded = new Map<string, Readonly<{ characterId: string; displayName: string | null }>>();
  const linkedNames = new Map<string, string[]>();
  const link = (characterKey: string, worldbookName: string) => {
    if (!worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) return;
    linkedNames.set(characterKey, [...linkedNames.get(characterKey) ?? [], worldbookName]);
  };
  for (const { characterKey, worldbookNames } of records) {
    for (const name of worldbookNames) link(characterKey, name);
  }
  for (const character of Array.isArray(characters) ? characters : []) {
    if (signal?.aborted) throw readAbortReason(signal);
    if (!isRecord(character) || typeof character.avatar !== 'string' || character.avatar === '') continue;
    const key = workshopTavernCharacterLinkKey(character.avatar);
    if (loaded.has(key)) continue;
    loaded.set(key, {
      characterId: character.avatar,
      displayName: typeof character.name === 'string' ? character.name : null,
    });
    const source = character.shallow === true || !isRecord(character.data)
      ? await readCharacter(character.avatar, signal).catch((error: unknown) => {
          diagnostic ??= describeFailure(error);
          return null;
        })
      : character;
    if (signal?.aborted) throw readAbortReason(signal);
    const primary = readCharacterPrimaryWorldbook(source);
    if (primary === undefined) {
      diagnostic ??= { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'character-response-invalid' };
    } else if (primary !== null) link(key, primary);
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
    .map((key) => card(key, []));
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
  if (!isRecord(character) || character.shallow === true || !isRecord(character.data)) return undefined;
  const extensions = character.data.extensions;
  if (extensions === undefined) return null;
  if (!isRecord(extensions)) return undefined;
  const primary = extensions.world;
  if (primary === undefined || primary === null || primary === '') return null;
  return typeof primary === 'string' ? primary : undefined;
}
