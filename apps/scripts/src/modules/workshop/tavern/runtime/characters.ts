import {
  getWorkshopLegacyCharacterPools,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/catalog-data/workshop-character-pools';
import {
  WORKSHOP_IMAGE_INDEX_SCHEMA_VERSION,
  workshopImageEntityNameSchema,
  workshopImageIndexSchemaV2,
  type WorkshopImageIndexV2,
  type WorkshopImageV2,
} from '@daoyuan/catalog/embed/protocol/workshop-images';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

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

export type WorkshopRuntimeEntity = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
  kind: 'worldbook' | 'character';
  displayName: string;
  images: readonly WorkshopImageV2[];
}>;

export type DaoyuanWorkshopPublicApi = Readonly<{
  readonly images: WorkshopImageIndexV2;
}>;

export class WorkshopImagesUnavailableError extends Error {
  readonly code = 'WORKSHOP_IMAGES_UNAVAILABLE' as const;

  constructor() {
    super('Workshop images are unavailable');
    this.name = 'WorkshopImagesUnavailableError';
  }
}

export type WorkshopContentRuntime = Readonly<{
  characters: WorkshopCharacters;
  publicApi: DaoyuanWorkshopPublicApi;
  replaceInstalledEntities(entities: readonly WorkshopRuntimeEntity[]): void;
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
    const parsed = workshopImageEntityNameSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  return Object.freeze([...new Set(valid)].sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  )));
}

function createImageIndex(
  runtimeEntities: readonly WorkshopRuntimeEntity[],
): WorkshopImageIndexV2 | null {
  const normalizedEntities = runtimeEntities.map((entity) => {
    const type: 'character' | 'sect' = entity.kind === 'character'
      ? 'character'
      : 'sect';
    return {
      displayName: workshopImageEntityNameSchema.parse(entity.displayName),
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
    images: WorkshopImageV2[];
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
        const frozenImage: WorkshopImageV2 = {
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
    schemaVersion: WORKSHOP_IMAGE_INDEX_SCHEMA_VERSION,
    data: Object.freeze({ entities }),
  };
  workshopImageIndexSchemaV2.parse(index);
  return Object.freeze(index) as WorkshopImageIndexV2;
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

export function createWorkshopContentRuntime(): WorkshopContentRuntime {
  let installed: readonly string[] = Object.freeze([]);
  let imageIndex: WorkshopImageIndexV2 | null = null;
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

  const publicApi = Object.freeze(Object.defineProperty({}, 'images', {
    enumerable: true,
    get(): WorkshopImageIndexV2 {
      if (imageIndex === null) throw new WorkshopImagesUnavailableError();
      return imageIndex;
    },
  })) as DaoyuanWorkshopPublicApi;

  return Object.freeze({
    characters,
    publicApi,
    replaceInstalledEntities(
      runtimeEntities: readonly WorkshopRuntimeEntity[],
    ): void {
      const nextInstalled = normalizedDisplayNames(
        runtimeEntities
          .filter(({ kind }) => kind === 'character')
          .map(({ displayName }) => displayName),
      );
      const nextImageIndex = createImageIndex(runtimeEntities);
      if (
        canonicalizeJson(nextInstalled) === canonicalizeJson(installed)
        && canonicalizeJson(nextImageIndex) === canonicalizeJson(imageIndex)
      ) return;
      installed = nextInstalled;
      imageIndex = nextImageIndex;
      randomCache.clear();
      legacyCache.clear();
    },
    clear(): void {
      installed = Object.freeze([]);
      imageIndex = null;
      randomCache.clear();
      legacyCache.clear();
    },
  });
}
