import {
  mapCharacterPoolSlots,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  type CharacterPoolSlots,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  characterPoolCandidates,
  distinctCharacterNames,
  eligibleBuiltinForSlot,
  eligibleForSlot,
  matchCharacterPoolSlots,
  type PoolCharacter,
} from '@daoyuan/domain/tavern/character-pool';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import {
  IMAGE_INDEX_SCHEMA_VERSION,
  imageIndexSchemaV2,
  type ImageEntityV2,
  type ImageIndexV2,
  type ImageV2,
} from '@daoyuan/content/images';
import {
  createWorkshopEntryIndexV1,
  type WorkshopEntryIndexEntryV1,
  type WorkshopEntryIndexEnvelopeV1,
} from '@daoyuan/domain/entry-index';
import { canonicalizeJson, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';


const RUNTIME_CACHE_LIMIT = 128;
const utf8Encoder = new TextEncoder();

export type RuntimeCharacterSeed = Readonly<{
  coreVersion: string;
  chatId: string;
  turn: number;
}>;

export type LegacyCharacterSelection = CharacterPoolSlots<string>;

/** The runtime's character API for Tavern scripts; a selection settles `null` when none can be made. */
export type WorkshopCharacters = Readonly<{
  rand(seed: RuntimeCharacterSeed): Promise<string | null>;
  randLegacy(seed: RuntimeCharacterSeed): Promise<LegacyCharacterSelection | null>;
}>;

/** The content runtime's selections, as Effects; `WorkshopCharacters` runs them for scripts. */
export type WorkshopCharacterSelection = Readonly<{
  rand(seed: RuntimeCharacterSeed): Effect.Effect<string | null>;
  randLegacy(seed: RuntimeCharacterSeed): Effect.Effect<LegacyCharacterSelection | null>;
}>;

export type WorkshopRuntimeEntity = WorkshopEntryIndexEntryV1 & Pick<PoolCharacter, 'injection'> & Readonly<{
  worldbookName: string;
  uid: number;
  images: readonly ImageV2[];
}>;

type ImageSource = Pick<WorkshopRuntimeEntity, 'kind' | 'displayName' | 'images'>;
export type BuiltinCharacter = Pick<WorkshopRuntimeEntity, 'primaryKeys' | 'injection'> & Readonly<{
  replacementImages?: ImageSource;
}>;
type Builtins = ReadonlyMap<number, BuiltinCharacter>;

export type WorkshopCharacterEntry = Pick<WorkshopRuntimeEntity, 'displayName' | 'worldbookName' | 'uid'>;

type WorkshopImageSnapshot =
  | Readonly<{ status: 'available'; value: ImageIndexV2 }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{ status: 'invalid'; error: WorkshopImageIndexError }>;

/**
 * Why this content has no image index. An `entity-type-ambiguous` name is a
 * character and a sect at once. An `index-invalid` one failed its schema: the
 * cause lists the issues, whose paths hold entity names, so only the fields
 * below a name are stated here.
 */
export class WorkshopImageIndexError extends TypeError {
  override readonly name = 'WorkshopImageIndexError';
  readonly _tag = 'WorkshopImageIndexError';

  constructor(
    readonly reason: 'entity-type-ambiguous' | 'index-invalid',
    readonly fields: readonly string[],
    options?: ErrorOptions,
  ) {
    super(`Workshop image index is invalid: ${reason}`, options);
  }
}

export type WorkshopContentSnapshot = Readonly<{
  entries: WorkshopEntryIndexEnvelopeV1;
  images: WorkshopImageSnapshot;
}>;

export type WorkshopContentRuntime = Readonly<{
  characters: WorkshopCharacterSelection;
  replaceContent(
    entities: readonly WorkshopRuntimeEntity[],
    workshopOrigin: string,
    builtins?: Builtins,
  ): WorkshopContentSnapshot;
  /**
   * What World Info must see to activate the entries of selected candidates:
   * each name, followed by an authored primary key of its entry when the name
   * is not one of them (the pool says 侯小妹, the entry's key is 候小妹).
   */
  scanTerms(names: readonly string[], slotIndexes: readonly number[], coreVersion: string): readonly string[];
  characterEntries(names: readonly string[]): readonly WorkshopCharacterEntry[];
  clear(): void;
}>;

function validSeed(input: unknown): input is RuntimeCharacterSeed {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }
  const seed = input as Partial<Record<keyof RuntimeCharacterSeed, unknown>>;
  return Object.keys(input).length === 3
    && typeof seed.coreVersion === 'string'
    && seed.coreVersion.length > 0
    && seed.coreVersion.length <= 64
    && seed.coreVersion === seed.coreVersion.trim()
    && typeof seed.chatId === 'string'
    && seed.chatId.length > 0
    && seed.chatId.length <= 1_024
    && seed.chatId === seed.chatId.trim()
    && !/[\p{Cc}\p{Cs}]/u.test(seed.chatId)
    && Number.isSafeInteger(seed.turn)
    && Number(seed.turn) >= 0;
}

function createImageIndex(
  runtimeEntities: readonly ImageSource[],
): ImageIndexV2 | null {
  const groups = new Map<string, {
    type: ImageEntityV2['type'];
    images: ImageV2[];
    seen: Set<string>;
  }>();
  for (const { kind, displayName, images } of runtimeEntities) {
    const type = kind === 'character' ? 'character' : 'sect';
    const group = groups.get(displayName) ?? { type, images: [], seen: new Set<string>() };
    // A namesake without images still makes a name ambiguous across kinds.
    if (group.type !== type) throw new WorkshopImageIndexError('entity-type-ambiguous', ['type']);
    for (const image of images) {
      const key = canonicalizeJson(image);
      if (group.seen.has(key)) continue;
      group.seen.add(key);
      group.images.push(image);
    }
    groups.set(displayName, group);
  }

  const populated = [...groups].flatMap(([name, { type, images }]) => images.length ? [[name, { type, images }] as const] : []);
  if (!populated.length) return null;
  const parsed = imageIndexSchemaV2.safeParse({
    schemaVersion: IMAGE_INDEX_SCHEMA_VERSION,
    data: { entities: Object.fromEntries(populated) },
  });
  if (!parsed.success) {
    // A path is data, entities, the name, then the fields; a list position tells nothing.
    const fields = parsed.error.issues.map(({ path }) => path.slice(3).filter((part) => typeof part === 'string').join('.'));
    throw new WorkshopImageIndexError('index-invalid', [...new Set(fields)].slice(0, 8), { cause: parsed.error });
  }
  const index = parsed.data;
  // The codec owns a copy of every image and freezes the tuples.
  for (const entity of Object.values(index.data.entities)) {
    for (const image of entity.images) {
      Object.freeze(image.tags);
      Object.freeze(image);
    }
    Object.freeze(entity);
  }
  Object.freeze(index.data.entities);
  Object.freeze(index.data);
  return Object.freeze(index);
}

const poolSlots = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;

// A key written as /pattern/flags is matched, not read; no text stands for it.
const REGEX_KEY = /^\/.+\/[a-z]*$/u;

/**
 * A name that is one of its entry's primary keys already activates it.
 * Otherwise the entry's first text key stands in for the name. Further keys
 * often name a sect, place or item (噬魂 is keyed 噬魂长老 and 万魂殿), and
 * scanning them would activate those entries as well.
 */
function activatingKey(name: string, keys: readonly string[]): readonly string[] {
  const literal = keys
    .map((key) => key.trim())
    .filter((key) => key !== '' && !REGEX_KEY.test(key));
  return literal.length === 0 || literal.includes(name) ? [] : [literal[0]!];
}

function digest(value: string): Effect.Effect<Uint8Array, unknown> {
  return Effect.tryPromise({
    try: () => digestSha256(utf8Encoder.encode(value)),
    catch: (cause) => cause,
  }).pipe(Effect.map((bytes) => new Uint8Array(bytes)));
}

function stableCandidateRank(seed: number, value: string): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function orderedCandidates(
  candidates: readonly string[],
  seed: number,
): readonly string[] {
  return candidates
    .map((value) => ({ value, rank: stableCandidateRank(seed, value) }))
    .sort((left, right) => (
      left.rank - right.rank
      || compareUtf16CodeUnits(left.value, right.value)
    ))
    .map(({ value }) => value);
}

function uniqueLegacySelection(
  candidatesBySlot: WorkshopLegacyCharacterPools,
  seedBytes: Uint8Array,
): LegacyCharacterSelection | null {
  if (candidatesBySlot.every((candidates) => candidates.length === 0)) return null;
  const view = new DataView(
    seedBytes.buffer,
    seedBytes.byteOffset,
    seedBytes.byteLength,
  );
  const ordered = mapCharacterPoolSlots((_, slot) => (
    orderedCandidates(candidatesBySlot[slot]!, view.getUint32(slot * Uint32Array.BYTES_PER_ELEMENT, false))
  ));
  const selectedBySlot = matchCharacterPoolSlots(ordered);
  return mapCharacterPoolSlots(({ slot }, index) => selectedBySlot[index] ?? `[${slot}]`);
}

/** One computation per key: later callers wait for the first one's value. */
function cacheResult<Value>(
  cache: Map<string, Deferred.Deferred<Value, unknown>>,
  key: string,
  create: Effect.Effect<Value, unknown>,
): Effect.Effect<Value, unknown> {
  return Effect.suspend(() => {
    const existing = cache.get(key);
    if (existing) return Deferred.await(existing);
    const value = Deferred.makeUnsafe<Value, unknown>();
    cache.set(key, value);
    if (cache.size > RUNTIME_CACHE_LIMIT) {
      const oldest = cache.keys().next().value as string | undefined;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return create.pipe(Effect.onExit((exit) => Effect.sync(() => {
      // A failed digest must not answer this seed again; the next call retries.
      if (!Exit.isSuccess(exit) && cache.get(key) === value) cache.delete(key);
      Deferred.doneUnsafe(value, exit);
    })));
  });
}

function imageSnapshot(
  runtimeEntities: readonly ImageSource[],
): WorkshopImageSnapshot {
  try {
    const value = createImageIndex(runtimeEntities);
    return value === null
      ? Object.freeze({ status: 'empty' })
      : Object.freeze({ status: 'available', value });
  } catch (error) {
    if (!(error instanceof WorkshopImageIndexError)) throw error;
    return Object.freeze({ status: 'invalid', error });
  }
}

export function createWorkshopContentRuntime(
  /** Receives a digest the platform refused; the selection it was for is absent. */
  onDigestFailure: (cause: unknown) => void = () => {},
): WorkshopContentRuntime {
  let installed: readonly WorkshopRuntimeEntity[] = [];
  let builtins: Builtins = new Map();
  // Each core's candidate slots with their JSON text, which every seed signature embeds.
  const slotsByCore = new Map<string, Readonly<{
    slots: WorkshopLegacyCharacterPools;
    json: string;
  }>>();
  let previous: WorkshopContentSnapshot | undefined;
  const randomCache = new Map<string, Deferred.Deferred<string | null, unknown>>();
  const legacyCache = new Map<string, Deferred.Deferred<ReturnType<
    typeof uniqueLegacySelection
  >, unknown>>();

  const snapshot = (seed: RuntimeCharacterSeed): Readonly<{
    slots: WorkshopLegacyCharacterPools;
    signature: string;
  }> | null => {
    let core = slotsByCore.get(seed.coreVersion);
    if (!core) {
      const pools = getWorkshopLegacyCharacterPools(seed.coreVersion);
      if (!pools) return null;
      const slots = characterPoolCandidates(pools, builtins, installed);
      core = Object.freeze({ slots, json: JSON.stringify(slots) });
      slotsByCore.set(seed.coreVersion, core);
    }
    const canonicalSeed = {
      coreVersion: seed.coreVersion,
      chatId: seed.chatId,
      turn: seed.turn,
    };
    return {
      slots: core.slots,
      // The text of JSON.stringify({ seed: canonicalSeed, slots }).
      signature: `{"seed":${JSON.stringify(canonicalSeed)},"slots":${core.json}}`,
    };
  };

  /**
   * A selection for a valid seed of a known core, or `null`. Its only failure
   * is a digest the platform refuses, which is `null` too. A throw in the
   * snapshot or the ranking is a bug: it is reported, and the public answer
   * stays `null`.
   */
  const select = <Value>(
    seed: RuntimeCharacterSeed,
    choose: (current: NonNullable<ReturnType<typeof snapshot>>) => Effect.Effect<Value | null, unknown>,
  ): Effect.Effect<Value | null> => Effect.suspend(() => {
    if (!validSeed(seed)) return Effect.succeed(null);
    const current = snapshot(seed);
    return current ? choose(current) : Effect.succeed(null);
  }).pipe(
    // A refused digest leaves this seed without a selection; the next call retries it.
    Effect.catch((cause) => Effect.sync(() => {
      onDigestFailure(cause);
      return null;
    })),
    Effect.catchDefect((defect) => Effect.sync(() => {
      reportDefect(defect);
      return null;
    })),
  );

  const characters: WorkshopCharacterSelection = Object.freeze({
    rand: (seed: RuntimeCharacterSeed) => select(seed, (current) => cacheResult(
      randomCache,
      `rand\u0000${current.signature}`,
      Effect.suspend(() => {
        const candidates = distinctCharacterNames(current.slots.flat());
        if (candidates.length === 0) return Effect.succeed(null);
        return digest(`daoyuan.workshop.characters.rand.v1\u0000${current.signature}`).pipe(
          Effect.map((seedBytes) => {
            const index = new DataView(
              seedBytes.buffer,
              seedBytes.byteOffset,
              seedBytes.byteLength,
            ).getUint32(0, false) % candidates.length;
            return candidates[index] ?? null;
          }),
        );
      }),
    )),
    randLegacy: (seed: RuntimeCharacterSeed) => select(seed, (current) => cacheResult(
      legacyCache,
      `legacy\u0000${current.signature}`,
      digest(`daoyuan.workshop.characters.rand-legacy.v1\u0000${current.signature}`).pipe(
        Effect.map((seedBytes) => uniqueLegacySelection(current.slots, seedBytes)),
      ),
    )),
  });

  const replaceCandidates = (
    nextInstalled: readonly WorkshopRuntimeEntity[],
    nextBuiltins: Builtins = new Map(),
  ): void => {
    installed = nextInstalled;
    builtins = nextBuiltins;
    slotsByCore.clear();
    randomCache.clear();
    legacyCache.clear();
  };

  return Object.freeze({
    characters,
    scanTerms(names, slotIndexes, coreVersion) {
      const builtinPools = getWorkshopLegacyCharacterPools(coreVersion);
      return [...new Set(slotIndexes.flatMap((slot) => {
        const name = names[slot]!;
        if (name === `[${poolSlots[slot]!.slot}]`) return [];
        const builtin = builtinPools?.[slot]?.includes(name) ? eligibleBuiltinForSlot(builtins, name, slot) : undefined;
        const modKeys = installed.filter((entry) => entry.displayName === name && eligibleForSlot(entry, slot))
          .flatMap((entry) => activatingKey(name, entry.primaryKeys));
        return [name, ...(builtin ? activatingKey(name, builtin.primaryKeys) : []), ...modKeys];
      }))];
    },
    characterEntries(names: readonly string[]): readonly WorkshopCharacterEntry[] {
      return installed.filter((entry) => names.some((name, slot) => (
        name === entry.displayName && eligibleForSlot(entry, slot)
      )));
    },
    replaceContent(
      runtimeEntities: readonly WorkshopRuntimeEntity[],
      workshopOrigin: string,
      nextBuiltins?: Builtins,
    ): WorkshopContentSnapshot {
      replaceCandidates(runtimeEntities.filter(({ kind }) => kind === 'character'), nextBuiltins);
      // Pool flags, UIDs and Worldbook names affect selection only. Compare the public outputs.
      const next = createWorkshopEntryIndexV1({
        revision: (previous?.entries.data.revision ?? 0) + 1,
        workshopOrigin,
        entries: runtimeEntities,
      });
      const images = imageSnapshot([
        ...runtimeEntities,
        ...Array.from(builtins.values()).flatMap(entry => entry.replacementImages ?? []),
      ]);
      const entries = previous?.entries.data.workshopOrigin === workshopOrigin
        && canonicalJsonEquals(previous.entries.data.entries, next.data.entries) ? previous.entries : next;
      if (previous?.entries === entries && canonicalJsonEquals(previous.images, images)) return previous;
      previous = Object.freeze({ entries, images });
      return previous;
    },
    clear(): void {
      replaceCandidates([]);
    },
  });
}
