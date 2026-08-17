import {
  getWorkshopLegacyCharacterPools,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/catalog-data/workshop-character-pools';
import {
  workshopDymodDisplayLabelSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

const RUNTIME_CACHE_LIMIT = 128;

export type RuntimeCharacterSeed = Readonly<{
  coreVersion: string;
  chatId: string;
  turn: number;
}>;

export type WorkshopCharacters = Readonly<{
  rand(seed: RuntimeCharacterSeed): Promise<string | null>;
  randLegacy(seed: RuntimeCharacterSeed): Promise<readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ] | null>;
}>;

export type WorkshopCharacterRuntime = Readonly<{
  characters: WorkshopCharacters;
  replaceInstalledCharacters(displayNames: readonly string[]): void;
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
    const parsed = workshopDymodDisplayLabelSchemaV1.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  return Object.freeze([...new Set(valid)].sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  )));
}

function candidateSlots(
  pools: WorkshopLegacyCharacterPools,
  installed: readonly string[],
): readonly (readonly string[])[] {
  return Object.freeze(pools.map((pool) => normalizedDisplayNames([
    ...pool,
    ...installed,
  ])));
}

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  ));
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
  return [...candidates].sort((left, right) => (
    stableCandidateRank(seed, left) - stableCandidateRank(seed, right)
    || (left < right ? -1 : left > right ? 1 : 0)
  ));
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
  const uniqueCandidates = new Set(candidatesBySlot.flat());
  if (uniqueCandidates.size < 8) return null;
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

  for (const slot of slotOrder) {
    if (!assign(slot, new Set())) return null;
  }
  if (selectedBySlot.some((candidate) => candidate === undefined)) return null;
  return Object.freeze(selectedBySlot) as readonly [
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

function cacheResult<Value>(
  cache: Map<string, Promise<Value>>,
  key: string,
  create: () => Promise<Value>,
): Promise<Value> {
  const existing = cache.get(key);
  if (existing) return existing;
  const value = create();
  cache.set(key, value);
  if (cache.size > RUNTIME_CACHE_LIMIT) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}

export function createWorkshopCharacterRuntime(): WorkshopCharacterRuntime {
  let installed: readonly string[] = Object.freeze([]);
  const randomCache = new Map<string, Promise<string | null>>();
  const legacyCache = new Map<string, Promise<ReturnType<
    typeof uniqueLegacySelection
  >>>();

  const snapshot = (seed: RuntimeCharacterSeed): Readonly<{
    slots: readonly (readonly string[])[];
    signature: string;
  }> | null => {
    const pools = getWorkshopLegacyCharacterPools(seed.coreVersion);
    if (!pools) return null;
    const slots = candidateSlots(pools, installed);
    const canonicalSeed = {
      coreVersion: seed.coreVersion,
      chatId: seed.chatId,
      turn: seed.turn,
    };
    return {
      slots,
      signature: JSON.stringify({ seed: canonicalSeed, slots }),
    };
  };

  const characters: WorkshopCharacters = Object.freeze({
    async rand(seed: RuntimeCharacterSeed): Promise<string | null> {
      try {
        if (!validSeed(seed)) return null;
        const current = snapshot(seed);
        if (!current) return null;
        const candidates = normalizedDisplayNames(current.slots.flat());
        if (candidates.length === 0) return null;
        return await cacheResult(
          randomCache,
          `rand\u0000${current.signature}`,
          async () => {
            const seedBytes = await digest(
              `daoyuan.workshop.characters.rand.v1\u0000${current.signature}`,
            );
            const index = new DataView(
              seedBytes.buffer,
              seedBytes.byteOffset,
              seedBytes.byteLength,
            ).getUint32(0, false) % candidates.length;
            return candidates[index] ?? null;
          },
        );
      } catch {
        return null;
      }
    },
    async randLegacy(seed: RuntimeCharacterSeed) {
      try {
        if (!validSeed(seed)) return null;
        const current = snapshot(seed);
        if (!current) return null;
        return await cacheResult(
          legacyCache,
          `legacy\u0000${current.signature}`,
          async () => uniqueLegacySelection(
            current.slots,
            await digest(
              `daoyuan.workshop.characters.rand-legacy.v1\u0000${current.signature}`,
            ),
          ),
        );
      } catch {
        return null;
      }
    },
  });

  return Object.freeze({
    characters,
    replaceInstalledCharacters(displayNames: readonly string[]): void {
      const next = normalizedDisplayNames(displayNames);
      if (JSON.stringify(next) === JSON.stringify(installed)) return;
      installed = next;
      randomCache.clear();
      legacyCache.clear();
    },
    clear(): void {
      installed = Object.freeze([]);
      randomCache.clear();
      legacyCache.clear();
    },
  });
}
