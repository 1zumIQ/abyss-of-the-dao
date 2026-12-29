import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
/** Other cards' saved Workshop links for installation maintenance. */
import { isHostRecord as isRecord } from '../host-operations/values';
import * as Effect from 'effect/Effect';
import * as z from 'zod';
import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  workshopTavernRegexEnabledFromDisabled,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';

import { WorkshopTavernHostError } from '../host-operations/errors';
import { createFailureTally } from '../host-operations/failure-tally';
import type { CharacterRegexSwitch } from '../shared/character-bridge';
import type { TavernFrame } from '../host-operations/tavern-frame';
import {
  workshopTavernCharacterIdSchema,
  workshopTavernWorldbookNameSchema,
  isWorkshopWorldbookName,
  workshopTavernCharacterLinkKey,
} from '../domain';
import { projectPersistedCharacterLinks, type PersistedSettingsReader } from './owner-host';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';
import type { WorkshopTavernCharacterLinks } from '../shared/read-bridge';
import { hostCall, thrownAsFailure, untilAborted } from '../shared/host-effect';

const cardNameSchema = z.string().max(WORKSHOP_CONTENT_LIMITS.name);

// The Tavern host decodes the request again at its own trust boundary.
const characterLinksRequestSchema = z.object({
  migration: z.boolean().optional(),
  characterIds: z.array(workshopTavernCharacterIdSchema)
    .max(WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
  signal: z.custom<AbortSignal>((value) => (
    isRecord(value) && typeof value.aborted === 'boolean'
  )).optional(),
});

type CardRow = { displayName: string | null; primary: string | null | undefined; regexes?: readonly CharacterRegexSwitch[] };

/** Only a full /characters/all row can stand in for an addressed card read. */
export function isCompleteRosterCard(row: Readonly<Record<string, unknown>>): boolean {
  return row.shallow !== true && isRecord(row.data);
}

/**
 * Every card's Workshop links: additional links from persisted settings and
 * primary links from the characters, which also name the cards. Lists
 * each card with a Workshop link and each requested character ID; only
 * Workshop-prefixed names leave the owner. Incomplete cards are read from
 * persistence once; an unreadable or malformed primary link leaves partial coverage.
 */
export function describeWorkshopCharacterLinks(
  frame: TavernFrame,
  input: unknown,
  readSettings: PersistedSettingsReader,
  readCharacter = (avatar: string) => hostCall((signal) => frame.fetchCharacter(avatar, { signal })),
  readRoster = () => hostCall((signal) => frame.fetchCharacters({ signal })),
  fallbackMs?: number,
): Effect.Effect<WorkshopTavernCharacterLinks, unknown> {
  return Effect.suspend(() => {
    const { characterIds, signal, migration } = characterLinksRequestSchema.parse(input);
    // The caller bounds the read and aborts it through `signal`. A read scope
    // shares its settings read with the scan that asked for these links.
    return untilAborted(
      collectCharacterLinks(frame, characterIds, readSettings, readCharacter, readRoster, migration, fallbackMs),
      signal,
    );
  }).pipe(thrownAsFailure);
}

const collectCharacterLinks = Effect.fn('tavern.character-links')(function* (
  frame: TavernFrame,
  characterIds: readonly string[],
  readSettings: PersistedSettingsReader,
  readCharacter: (avatar: string) => Effect.Effect<unknown, unknown>,
  readRoster: () => Effect.Effect<unknown, unknown>,
  migration?: boolean,
  fallbackMs?: number,
): Effect.fn.Return<WorkshopTavernCharacterLinks, unknown> {
  // The page is told the first failure. The Console lists them all when there are more.
  let diagnostic: WorkshopTavernFailureDiagnostic | undefined;
  const tally = createFailureTally();
  const failed = (step: string, error: unknown) => {
    tally.add(step, error);
    diagnostic ??= { stage: 'ownership-scan', field: 'worldbook-bindings', ...diagnoseTavernHostFailure(error) };
  };
  const records = yield* readSettings().pipe(
    Effect.flatMap((settings) => Effect.try({ try: () => projectPersistedCharacterLinks(settings), catch: (error) => error })),
    Effect.catch((error) => Effect.sync((): ReturnType<typeof projectPersistedCharacterLinks> => {
      failed('settings-read', error);
      return [];
    })),
  );
  const loaded = new Map<string, Readonly<{ characterId: string; displayName: string | null }>>();
  const linkedNames = new Map<string, string[]>();
  const link = (characterKey: string, worldbookName: string) => {
    if (!isWorkshopWorldbookName(worldbookName)) return;
    linkedNames.set(characterKey, [...linkedNames.get(characterKey) ?? [], worldbookName]);
  };
  for (const { characterKey, worldbookNames } of records) {
    for (const name of worldbookNames) link(characterKey, name);
  }
  const limit = WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards;
  const invalid = (step: string) => {
    failed(step, new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character data is invalid'));
  };
  const oversized = (step: string) => {
    failed(step, new WorkshopTavernHostError('size-limit-exceeded', 'Too many cards to read'));
  };
  const candidates = new Map<string, CardRow>();
  function discover(row: unknown, durable: boolean) {
    const avatar = isRecord(row) ? row.avatar : undefined;
    if (!isRecord(row) || typeof avatar !== 'string' || !workshopTavernCharacterIdSchema.safeParse(avatar).success) {
      invalid('roster-row');
      return;
    }
    if (candidates.has(avatar)) return;
    candidates.set(avatar, {
      displayName: cardNameSchema.safeParse(row.name).data ?? null,
      primary: durable ? readCharacterPrimaryWorldbook(row) : undefined,
      ...(durable && { regexes: readCharacterRegexes(row) }),
    });
  }

  yield* readRoster().pipe(
    Effect.flatMap((roster) => Effect.try({
      try: () => {
        if (!Array.isArray(roster)) invalid('roster-read');
        else for (const row of roster) discover(row, true);
      },
      catch: (error) => error,
    })),
    Effect.catch((error) => Effect.sync(() => { failed('roster-read', error); })),
  );
  // Stock filters cards it failed to process out of /all. A known page avatar
  // missing there still needs an addressed, durable read.
  const { characters } = frame.readCharacters();
  if (Array.isArray(characters) || isRecord(characters)) {
    for (const row of Object.values(characters)) discover(row, false);
  }
  const missing = [...candidates].filter(([, card]) => card.primary === undefined);
  const concurrency = 4;
  if (missing.length > limit) oversized('character-read');
  const fallback = missing.slice(0, limit);
  const readFallback = ([avatar, card]: readonly [string, CardRow]) => readCharacter(avatar).pipe(
    Effect.flatMap((row) => Effect.try({
      try: () => {
        if (!isRecord(row) || row.shallow === true || (row.avatar !== undefined && row.avatar !== avatar)) {
          throw new WorkshopTavernHostError('character-response-invalid', 'Unexpected character readback');
        }
        card.primary = readCharacterPrimaryWorldbook(row);
        card.regexes = readCharacterRegexes(row);
        if (card.primary === undefined) invalid('character-read');
        const name = cardNameSchema.safeParse(row.name);
        if (name.success) card.displayName = name.data;
      },
      catch: (error) => error,
    })),
    Effect.catch((error) => Effect.sync(() => { failed('character-read', error); })),
  );
  if (fallback.length > 0) {
    // One deadline covers all batches. Interrupting the reads still leaves
    // saved links and completed cards available to the projection below.
    const fillMissing = Effect.gen(function* () {
      for (let i = 0; i < fallback.length; i += concurrency) {
        yield* Effect.forEach(fallback.slice(i, i + concurrency), readFallback, { concurrency: 'unbounded', discard: true });
      }
    });
    const expired = () => Effect.sync(() => failed(
      'character-read', new WorkshopTavernHostError('host-operation-timeout', 'Character link reads timed out'),
    ));
    if (fallbackMs === undefined) yield* fillMissing;
    else if (fallbackMs > 0) yield* fillMissing.pipe(Effect.timeoutOrElse({ duration: fallbackMs, orElse: expired }));
    // A zero-duration race could still dispatch the first batch.
    else if (!diagnostic) yield* expired();
  }
  for (const [avatar, { displayName, primary }] of candidates) {
    const key = workshopTavernCharacterLinkKey(avatar);
    if (loaded.has(key)) invalid('character-key-repeated');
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
  const listedLinks = linked.slice(0, limit);
  const listed = new Set(listedLinks.map(({ characterKey }) => characterKey));
  const requested = [...new Set(characterIds.map(workshopTavernCharacterLinkKey))]
    .filter((key) => !listed.has(key))
    .map((key) => card(key, linkedNames.get(key) ?? []));
  if (linked.length > limit) oversized('linked-cards');
  const failures = tally.rows();
  if (failures.reduce((total, { count }) => total + count, 0) > 1) {
    console.warn('[DaoYuan Workshop] Several reads of card links failed.', failures);
  }
  // Only an adapter that reads `coreVersion` asks for migration cards: those
  // released before it never send `migration`, and earlier bridges ignore it.
  const migrationCards = migration ? [...candidates].flatMap(([characterId, { displayName, primary, regexes }]) => {
    const source = displayName === null ? undefined : registeredCardByName(displayName);
    if (!source || !primary || isWorkshopWorldbookName(primary)) return [];
    // Only the card's own built-in DLC Regexes, still under their reviewed names, carry switches to migrate.
    const builtin = new Map(cardBuiltinRegexes(source.coreVersion).values());
    const switches = regexes?.filter(({ id, scriptName }) => builtin.get(id) === scriptName) ?? [];
    return [{
      characterId, primary, coreVersion: source.coreVersion,
      ...(switches.length > 0 && { regexes: switches }),
    }];
  }).slice(0, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records) : [];
  return {
    ...(migrationCards.length > 0 && { migrationCards }),
    cards: [...listedLinks, ...requested],
    complete: diagnostic === undefined,
    ...(diagnostic === undefined ? {} : { diagnostic }),
  };
}, thrownAsFailure);

/** A loaded card's Regex switches; none when the card is not fully loaded. */
function readCharacterRegexes(character: unknown): readonly CharacterRegexSwitch[] | undefined {
  const extensions = isRecord(character) && isRecord(character.data) ? character.data.extensions : undefined;
  const scripts = isRecord(extensions) ? extensions.regex_scripts : undefined;
  if (!Array.isArray(scripts)) return undefined;
  return scripts.flatMap(script => isRecord(script) && typeof script.id === 'string' && typeof script.scriptName === 'string'
    ? [{ id: script.id, scriptName: script.scriptName, enabled: workshopTavernRegexEnabledFromDisabled(script.disabled) }] : []);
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
