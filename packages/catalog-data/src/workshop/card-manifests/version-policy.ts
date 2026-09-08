import type { RegisteredVersionKey } from '@daoyuan/catalog/versioning';

type CardManifestRegistration = Readonly<{
  coreVersion: string;
  catalogVersion: RegisteredVersionKey;
  formalName: string;
  aliases: readonly string[];
  inheritsFrom?: string;
}>;

/** Fixed card publications, independent of the Wiki series' latest input. */
export const CARD_MANIFEST_REGISTRY = [
  {
    coreVersion: '4.9.0',
    catalogVersion: 'v49',
    formalName: '《道渊》4.9版本',
    aliases: [],
  },
  {
    coreVersion: '5.0.0',
    catalogVersion: 'v50',
    formalName: '《道渊》v5.0',
    aliases: [],
  },
  {
    coreVersion: '5.1.0',
    catalogVersion: 'v51',
    formalName: '《道渊》v5.1',
    aliases: [],
  },
  {
    coreVersion: '5.2.0',
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
  },
  {
    coreVersion: '5.3.0',
    catalogVersion: 'v53',
    formalName: '《道渊》v5.3',
    aliases: ['《道渊》v5.31'],
    inheritsFrom: '5.2.0',
  },
  {
    coreVersion: '5.4.0',
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4',
    aliases: [],
    inheritsFrom: '5.3.0',
  },
  {
    coreVersion: '5.4.2',
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4.2',
    aliases: [],
    inheritsFrom: '5.4.0',
  },
] as const satisfies readonly CardManifestRegistration[];

export type CardManifestCoreVersion = (typeof CARD_MANIFEST_REGISTRY)[number]['coreVersion'];

export const CARD_MANIFEST_CORE_VERSIONS = Object.freeze(
  CARD_MANIFEST_REGISTRY.map(({ coreVersion }) => coreVersion),
);

const REGISTRATION_BY_CORE_VERSION = new Map<string, CardManifestRegistration>(
  CARD_MANIFEST_REGISTRY.map((registration) => [registration.coreVersion, registration]),
);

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
    lineage.push(current as CardManifestCoreVersion);
    current = registration.inheritsFrom;
  }

  return Object.freeze(lineage);
}
