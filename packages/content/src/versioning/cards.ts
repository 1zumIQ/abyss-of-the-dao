import {
  VERSION_DEFINITIONS,
  type CardDefinition,
} from './definitions';
import type { RegisteredVersionKey } from './registry';

export { VERSION_DEFINITIONS, type CardComponentProfile } from './definitions';
export { cardSourceFile } from './card-source';

type RegisteredCardDefinition = (typeof VERSION_DEFINITIONS.cards)[number];
type ManifestCardDefinition = Extract<RegisteredCardDefinition, { manifest: object }>;

export type CardCoreVersion = RegisteredCardDefinition['coreVersion'];
export type CardManifestCoreVersion = ManifestCardDefinition['coreVersion'];
export type OpeningCoreVersion = Extract<RegisteredCardDefinition, { opening: true }>['coreVersion'];
export type WorkshopCharacterPoolCoreVersion = Extract<
  RegisteredCardDefinition,
  { characterPools: true }
>['coreVersion'];

export type CardManifestRegistration = Pick<CardDefinition, 'formalName' | 'aliases'>
  & Exclude<CardDefinition['manifest'], false>
  & Readonly<{ coreVersion: CardManifestCoreVersion; catalogVersion: RegisteredVersionKey }>;

function hasManifest(card: CardDefinition): card is ManifestCardDefinition {
  return card.manifest !== false;
}

/** Fixed card publications, independent of the Wiki series' latest input. */
export const CARD_MANIFEST_REGISTRY = Object.freeze(
  VERSION_DEFINITIONS.cards.filter(hasManifest).map(({
    coreVersion, catalogVersion, formalName, aliases, manifest,
  }) => ({ coreVersion, catalogVersion, formalName, aliases, ...manifest })),
) satisfies readonly CardManifestRegistration[];

export const CARD_MANIFEST_CORE_VERSIONS = Object.freeze(
  CARD_MANIFEST_REGISTRY.map(({ coreVersion }) => coreVersion),
);

export const injectionId = 'dlc:daoyuan.workshop_character_pool';

export const WORKSHOP_CHARACTER_POOL_CORE_VERSIONS = Object.freeze(
  VERSION_DEFINITIONS.cards
    .filter((card): card is Extract<RegisteredCardDefinition, { characterPools: true }> => (
      card.characterPools
    ))
    .map(({ coreVersion }) => coreVersion),
);

export function isWorkshopCharacterPoolCoreVersion(coreVersion: string): coreVersion is WorkshopCharacterPoolCoreVersion {
  return WORKSHOP_CHARACTER_POOL_CORE_VERSIONS.some((supported) => supported === coreVersion);
}

export const OPENING_CORE_VERSIONS = Object.freeze(
  VERSION_DEFINITIONS.cards
    .filter((card): card is Extract<RegisteredCardDefinition, { opening: true }> => card.opening)
    .map(({ coreVersion }) => coreVersion),
);

function latestOpeningCoreVersion(): OpeningCoreVersion {
  const latest = OPENING_CORE_VERSIONS.at(-1);
  if (!latest) throw new Error('At least one opening core version must be registered.');
  return latest;
}

export const DEFAULT_OPENING_CORE_VERSION = latestOpeningCoreVersion();

/** Preserve the existing UI labels while keeping nonzero patches distinguishable. */
export function formatCardCoreVersionLabel(coreVersion: string): string {
  return coreVersion.replace(/\.0$/, '');
}

const REGISTRATION_BY_CORE_VERSION = new Map<string, CardManifestRegistration>(
  CARD_MANIFEST_REGISTRY.map((registration) => [registration.coreVersion, registration]),
);

/** Exact identity lookup; no name parsing, normalization, or version fallback. */
export function registeredCardByName(name: string) {
  return CARD_MANIFEST_REGISTRY.find(({ formalName, aliases }) =>
    formalName === name || aliases.some(alias => alias === name));
}

export function getCardManifestRegistration(coreVersion: string) {
  return REGISTRATION_BY_CORE_VERSION.get(coreVersion);
}

/** Inherit identity only when the ancestor's exact locator survives in the source. */
export function getCardManifestCoreVersionLineage(
  coreVersion: CardManifestCoreVersion,
): readonly CardManifestCoreVersion[] {
  const lineage: CardManifestCoreVersion[] = [];
  const visited = new Set<string>();
  let current: string | undefined = coreVersion;

  while (current) {
    if (visited.has(current)) {
      throw new Error(`Cyclic CardManifest version inheritance at ${current}`);
    }
    visited.add(current);
    const registration = getCardManifestRegistration(current);
    if (!registration) {
      throw new Error(`Unsupported CardManifest core version: ${current}`);
    }
    lineage.push(registration.coreVersion);
    current = registration.inheritsFrom;
  }

  return Object.freeze(lineage);
}
