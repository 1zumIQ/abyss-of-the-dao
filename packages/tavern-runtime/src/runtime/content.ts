import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { getApplauseCharacterById } from '@daoyuan/content/character/registry';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import {
  getWorkshopLegacyCharacterPools,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/card-data/character-pools';
import {
  IMAGE_INDEX_SCHEMA_VERSION,
  imageIndexSchemaV2,
  imageNameSchema,
  type ImageIndexV2,
  type ImageV2,
} from '@daoyuan/content/images';
import {
  createWorkshopEntryIndexV1,
  type WorkshopEntryIndexEntryV1,
  type WorkshopEntryIndexEnvelopeV1,
} from '@daoyuan/domain/entry-index';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { reportDefect } from '@daoyuan/effect-kit/defect';


const RUNTIME_CACHE_LIMIT = 128;
const utf8Encoder = new TextEncoder();

export type RuntimeCharacterSeed = Readonly<{
  coreVersion: string;
  chatId: string;
  turn: number;
}>;

export type LegacyCharacterSelection = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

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

export type WorkshopRuntimeEntity = Readonly<{
  packageId: string;
  packageDisplayName: string;
  version: string;
  entryId: string;
  kind: WorkshopEntityEntryKind;
  displayName: string;
  injection?: Partial<Record<typeof WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[number]['pool'], boolean>>;
  primaryKeys: readonly string[];
  worldbookName: string;
  uid: number;
  images: readonly ImageV2[];
}>;

export type WorkshopCharacterEntry = Pick<WorkshopRuntimeEntity, 'displayName' | 'worldbookName' | 'uid'>;

type WorkshopImageSnapshot =
  | Readonly<{ status: 'available'; value: ImageIndexV2 }>
  | Readonly<{ status: 'empty' | 'invalid' }>;

export type WorkshopContentSnapshot = Readonly<{
  entries: WorkshopEntryIndexEnvelopeV1;
  images: WorkshopImageSnapshot;
}>;

export type WorkshopContentRuntime = Readonly<{
  characters: WorkshopCharacterSelection;
  replaceContent(
    entities: readonly WorkshopRuntimeEntity[],
    workshopOrigin: string,
    enabledBuiltinEntryUids: readonly number[],
    builtinPrimaryKeys?: ReadonlyMap<number, readonly string[]>,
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

function normalizedDisplayNames(input: readonly string[]): readonly string[] {
  const valid = input.flatMap((value) => {
    const parsed = imageNameSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  return Object.freeze([...new Set(valid)].sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  )));
}

function createImageIndex(
  runtimeEntities: readonly WorkshopRuntimeEntity[],
): ImageIndexV2 | null {
  const normalizedEntities = runtimeEntities.map((entity) => {
    const type: 'character' | 'sect' = entity.kind === 'character'
      ? 'character'
      : 'sect';
    return {
      displayName: imageNameSchema.parse(entity.displayName),
      images: entity.images,
      type,
    };
  });
  const entityTypesByName = new Map<string, 'character' | 'sect'>();
  for (const entity of normalizedEntities) {
    const existingType = entityTypesByName.get(entity.displayName);
    if (existingType !== undefined && existingType !== entity.type) {
      throw new TypeError('Workshop image entity type is ambiguous');
    }
    entityTypesByName.set(entity.displayName, entity.type);
  }

  const entitiesByName = new Map<string, Readonly<{
    type: 'character' | 'sect';
    images: ImageV2[];
    signatures: Set<string>;
  }>>();
  for (const entity of normalizedEntities) {
    if (entity.images.length === 0) continue;
    const existing = entitiesByName.get(entity.displayName);
    const current = existing ?? {
      type: entity.type,
      images: [],
      signatures: new Set<string>(),
    };
    for (const image of entity.images) {
      const signature = canonicalizeJson(image);
      if (!current.signatures.has(signature)) {
        current.signatures.add(signature);
        const tags = [...image.tags];
        Object.freeze(tags);
        const frozenImage: ImageV2 = {
          ...image,
          tags,
        };
        Object.freeze(frozenImage);
        current.images.push(frozenImage);
      }
    }
    entitiesByName.set(entity.displayName, current);
  }
  if (entitiesByName.size === 0) return null;

  const entities = Object.freeze(Object.fromEntries(
    [...entitiesByName].map(([displayName, entity]) => [
      displayName,
      Object.freeze({
        type: entity.type,
        images: Object.freeze(entity.images),
      }),
    ]),
  ));
  const index = {
    schemaVersion: IMAGE_INDEX_SCHEMA_VERSION,
    data: Object.freeze({ entities }),
  };
  imageIndexSchemaV2.parse(index);
  return Object.freeze(index) as ImageIndexV2;
}

const poolSlots = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;

function eligibleForSlot(entry: WorkshopRuntimeEntity, slot: number): boolean {
  return entry.injection?.[poolSlots[slot]!.pool] !== false;
}

function candidateSlots(
  pools: WorkshopLegacyCharacterPools,
  installed: readonly WorkshopRuntimeEntity[],
  enabledBuiltins: ReadonlySet<string>,
): readonly (readonly string[])[] {
  return Object.freeze(pools.map((pool, slot) => normalizedDisplayNames([
    ...pool.filter((name) => (
      // 5.2 shipped this pair as one literal choice; both entries must be enabled.
      name === '柳青螭,顾清清'
        ? enabledBuiltins.has('柳青螭') && enabledBuiltins.has('顾清清')
        : enabledBuiltins.has(name)
    )),
    ...installed.filter((entry) => eligibleForSlot(entry, slot)).map((entry) => entry.displayName),
  ])));
}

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

function builtinKeysByDisplayName(
  enabledBuiltinEntryUids: readonly number[],
  builtinPrimaryKeys: ReadonlyMap<number, readonly string[]>,
): ReadonlyMap<string, readonly string[]> {
  const keys = new Map<string, string[]>();
  const add = (displayName: string, entryKeys: readonly string[]): void => {
    const name = imageNameSchema.safeParse(displayName);
    if (!name.success) return;
    let known = keys.get(name.data);
    if (known === undefined) {
      known = [];
      keys.set(name.data, known);
    }
    known.push(...activatingKey(name.data, entryKeys));
  };
  for (const uid of enabledBuiltinEntryUids) {
    const character = getApplauseCharacterById(uid);
    if (character) add(character.name, builtinPrimaryKeys.get(uid) ?? []);
  }
  return keys;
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
      || (left.value < right.value ? -1 : left.value > right.value ? 1 : 0)
    ))
    .map(({ value }) => value);
}

function uniqueLegacySelection(
  candidatesBySlot: readonly (readonly string[])[],
  seedBytes: Uint8Array,
): readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
] | null {
  if (candidatesBySlot.length !== 8) return null;
  if (candidatesBySlot.every((candidates) => candidates.length === 0)) return null;
  const view = new DataView(
    seedBytes.buffer,
    seedBytes.byteOffset,
    seedBytes.byteLength,
  );
  const ordered = candidatesBySlot.map((candidates, slot) => (
    orderedCandidates(candidates, view.getUint32((slot % 8) * 4, false))
  ));
  const slotOrder = Array.from({ length: 8 }, (_, index) => index).sort(
    (left, right) => ordered[left].length - ordered[right].length
      || left - right,
  );
  const ownerByCandidate = new Map<string, number>();
  const selectedBySlot = Array<string | undefined>(8).fill(undefined);

  const assign = (slot: number, visited: Set<string>): boolean => {
    for (const candidate of ordered[slot]) {
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      const owner = ownerByCandidate.get(candidate);
      if (owner !== undefined && !assign(owner, visited)) continue;
      ownerByCandidate.set(candidate, slot);
      selectedBySlot[slot] = candidate;
      return true;
    }
    return false;
  };

  // A failed augmenting path leaves earlier matches intact. Other slots
  // can still be filled with distinct names from their own candidate pools.
  for (const slot of slotOrder) {
    assign(slot, new Set());
  }
  return Object.freeze(selectedBySlot.map((name, slot) => name ?? `[${poolSlots[slot]!.slot}]`)) as readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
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

function compareEntryIdentity(
  left: WorkshopEntryIndexEntryV1,
  right: WorkshopEntryIndexEntryV1,
): number {
  return left.packageId < right.packageId ? -1
    : left.packageId > right.packageId ? 1
      : left.version < right.version ? -1
        : left.version > right.version ? 1
          : left.entryId < right.entryId ? -1
            : left.entryId > right.entryId ? 1
              : 0;
}

function projectEntryIndexEntries(
  runtimeEntities: readonly WorkshopRuntimeEntity[],
): readonly WorkshopEntryIndexEntryV1[] {
  return Object.freeze(runtimeEntities.map((entity) => Object.freeze({
    packageId: entity.packageId,
    packageDisplayName: entity.packageDisplayName,
    version: entity.version,
    entryId: entity.entryId,
    kind: entity.kind,
    displayName: entity.displayName,
    primaryKeys: entity.primaryKeys,
  })).sort(compareEntryIdentity));
}

function imageSnapshot(
  runtimeEntities: readonly WorkshopRuntimeEntity[],
): WorkshopImageSnapshot {
  try {
    const value = createImageIndex(runtimeEntities);
    return value === null
      ? Object.freeze({ status: 'empty' })
      : Object.freeze({ status: 'available', value });
  } catch {
    return Object.freeze({ status: 'invalid' });
  }
}

export function createWorkshopContentRuntime(): WorkshopContentRuntime {
  let installed: readonly WorkshopRuntimeEntity[] = [];
  let enabledBuiltins: ReadonlySet<string> = new Set();
  let builtinScanKeys: ReadonlyMap<string, readonly string[]> = new Map();
  // Each core's candidate slots with their JSON text, which every seed signature embeds.
  const slotsByCore = new Map<string, Readonly<{
    slots: readonly (readonly string[])[];
    json: string;
  }>>();
  let entryRevision = 0;
  let entryCache: Readonly<{
    signature: string;
    value: WorkshopEntryIndexEnvelopeV1;
  }> | null = null;
  let projectionCache: Readonly<{
    signature: string;
    value: WorkshopContentSnapshot;
  }> | null = null;
  const randomCache = new Map<string, Deferred.Deferred<string | null, unknown>>();
  const legacyCache = new Map<string, Deferred.Deferred<ReturnType<
    typeof uniqueLegacySelection
  >, unknown>>();

  const snapshot = (seed: RuntimeCharacterSeed): Readonly<{
    slots: readonly (readonly string[])[];
    signature: string;
  }> | null => {
    let core = slotsByCore.get(seed.coreVersion);
    if (!core) {
      const pools = getWorkshopLegacyCharacterPools(seed.coreVersion);
      if (!pools) return null;
      const slots = candidateSlots(pools, installed, enabledBuiltins);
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
    Effect.orElseSucceed(() => null),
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
        const candidates = normalizedDisplayNames(current.slots.flat());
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
    nextBuiltinUids: readonly number[],
    nextBuiltinScanKeys: ReadonlyMap<string, readonly string[]>,
  ): void => {
    installed = nextInstalled;
    builtinScanKeys = nextBuiltinScanKeys;
    enabledBuiltins = new Set(nextBuiltinUids.flatMap((uid) => {
      const character = getApplauseCharacterById(uid);
      return character ? [character.name] : [];
    }));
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
        const builtinKeys = builtinPools?.[slot]?.includes(name) ? builtinScanKeys.get(name) : undefined;
        const modKeys = installed.filter((entry) => entry.displayName === name && eligibleForSlot(entry, slot))
          .flatMap((entry) => activatingKey(name, entry.primaryKeys));
        return [name, ...(builtinKeys ?? []), ...modKeys];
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
      nextBuiltinUids: readonly number[],
      nextBuiltinKeys: ReadonlyMap<number, readonly string[]> = new Map(),
    ): WorkshopContentSnapshot {
      replaceCandidates(runtimeEntities.filter(({ kind }) => kind === 'character'), nextBuiltinUids, builtinKeysByDisplayName(
        nextBuiltinUids,
        nextBuiltinKeys,
      ));
      const projectionSignature = canonicalizeJson({
        workshopOrigin,
        entities: runtimeEntities,
      });
      if (projectionCache?.signature === projectionSignature) {
        return projectionCache.value;
      }

      const indexEntries = projectEntryIndexEntries(runtimeEntities);
      const entrySignature = canonicalizeJson({ workshopOrigin, entries: indexEntries });
      let entries = entryCache?.signature === entrySignature
        ? entryCache.value
        : null;
      if (entries === null) {
        const nextRevision = entryRevision + 1;
        entries = createWorkshopEntryIndexV1({
          revision: nextRevision,
          workshopOrigin,
          entries: indexEntries,
        });
        entryRevision = nextRevision;
        entryCache = Object.freeze({
          signature: entrySignature,
          value: entries,
        });
      }

      const value = Object.freeze({
        entries,
        images: imageSnapshot(runtimeEntities),
      });
      projectionCache = Object.freeze({
        signature: projectionSignature,
        value,
      });
      return value;
    },
    clear(): void {
      replaceCandidates([], [], new Map());
    },
  });
}
