import { z } from 'zod';
import semver from 'semver';

import { VERSION_DEFINITIONS } from '@daoyuan/catalog/versioning/cards';
import {
  cardCoreVersionSchema,
  cardSourceNameSchema,
} from '@daoyuan/catalog-data/workshop-card-manifests/definition';

const seriesKeySchema = z.string().regex(/^v\d+$/u);

/** One owner for Wiki registration and publication-policy invariants. */
export function validateWikiVersionPolicy(
  registry: readonly Readonly<{ key: string; label: string; coreVersion: string }>[],
  policy: Readonly<{ published: readonly string[]; default: string; termIndexLatest: string }>,
): string[] {
  const errors: string[] = [];
  const keys = registry.map(({ key }) => key);
  const labels = registry.map(({ label }) => label);
  const coreVersions = registry.map(({ coreVersion }) => coreVersion);

  collectDuplicates(keys).forEach((key) => errors.push(`Registry key is duplicated: ${key}`));
  collectDuplicates(labels).forEach((label) => errors.push(`Registry label is duplicated: ${label}`));
  collectDuplicates(coreVersions).forEach((coreVersion) => (
    errors.push(`Registry core version is duplicated: ${coreVersion}`)
  ));

  for (const registration of registry) {
    if (!/^v\d+$/u.test(registration.key)) {
      errors.push(`Registry key is invalid: ${registration.key}`);
    }
    if (!cardCoreVersionSchema.safeParse(registration.coreVersion).success) {
      errors.push(`Registry core version is invalid: ${registration.coreVersion}`);
    }
  }

  for (let index = 1; index < registry.length; index += 1) {
    const previous = registry[index - 1]!;
    const current = registry[index]!;
    if (
      cardCoreVersionSchema.safeParse(previous.coreVersion).success
      && cardCoreVersionSchema.safeParse(current.coreVersion).success
      && semver.compare(previous.coreVersion, current.coreVersion) >= 0
    ) {
      errors.push(`Registry must be ordered old-to-new: ${previous.key} precedes ${current.key}`);
    }
  }

  const registered = new Set(keys);
  const published = [...policy.published];
  collectDuplicates(published).forEach((key) => errors.push(`Policy published key is duplicated: ${key}`));

  let previousRegistryIndex = -1;
  for (const key of published) {
    const registryIndex = keys.indexOf(key);
    if (registryIndex < 0) {
      errors.push(`Policy publishes an unregistered version: ${key}`);
      continue;
    }
    if (registryIndex <= previousRegistryIndex) {
      errors.push(`Policy published versions must preserve Registry old-to-new order: ${key}`);
    }
    previousRegistryIndex = registryIndex;
  }

  for (const [name, value] of [
    ['default', policy.default],
    ['termIndexLatest', policy.termIndexLatest],
  ] as const) {
    if (!registered.has(value)) errors.push(`Policy ${name} is not registered: ${value}`);
    if (!published.includes(value)) errors.push(`Policy ${name} is not published: ${value}`);
  }

  return errors;
}

export function collectDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}


/** Local authoring configuration; never a persisted or publicly served wire format. */
export const versionDefinitionsSchema = z.object({
  catalog: z.array(z.object({
    key: seriesKeySchema,
    label: z.string().min(1),
    coreVersion: cardCoreVersionSchema,
  })).min(1),
  catalogPolicy: z.object({
    published: z.array(seriesKeySchema).min(1),
    default: seriesKeySchema,
    termIndexLatest: seriesKeySchema,
  }),
  cards: z.array(z.object({
    coreVersion: cardCoreVersionSchema,
    catalogVersion: seriesKeySchema,
    formalName: cardSourceNameSchema,
    aliases: z.array(cardSourceNameSchema),
    manifest: z.union([
      z.literal(false),
      z.object({
        componentProfile: z.enum(['base', 'treasure', 'expanded']),
        inheritsFrom: cardCoreVersionSchema.optional(),
      }),
    ]),
    characterPools: z.boolean(),
    opening: z.boolean(),
  })).min(1),
}).superRefine((definitions, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  const seriesByKey = new Map(definitions.catalog.map((series) => [series.key, series]));
  const cardsByCore = new Map(definitions.cards.map((card) => [card.coreVersion, card]));
  if (cardsByCore.size !== definitions.cards.length) issue('Duplicate exact card version');
  for (const message of validateWikiVersionPolicy(definitions.catalog, definitions.catalogPolicy)) issue(message);
  for (const series of definitions.catalog) {
    if (cardsByCore.get(series.coreVersion)?.catalogVersion !== series.key) {
      issue(`Wiki ${series.key} must select a registered card in the same series`);
    }
  }

  const recognizedNames = new Set<string>();
  for (const [index, card] of definitions.cards.entries()) {
    const parsedCore = semver.parse(card.coreVersion);
    if (!parsedCore) continue; // The field schema already reports a malformed version.
    const series = seriesByKey.get(card.catalogVersion);
    if (!series || `${parsedCore.major}.${parsedCore.minor}` !== series.label) {
      issue(`Card ${card.coreVersion} must belong to its registered Wiki series`);
    }
    const previousCore = index > 0 ? semver.parse(definitions.cards[index - 1]!.coreVersion) : null;
    if (previousCore && semver.compare(previousCore, parsedCore) >= 0) {
      issue('Exact cards must be ordered old-to-new');
    }
    for (const name of [card.formalName, ...card.aliases]) {
      if (recognizedNames.has(name)) issue(`Duplicate exact card name: ${name}`);
      recognizedNames.add(name);
    }
    if (!card.manifest) {
      if (card.characterPools || card.opening) issue(`Card ${card.coreVersion} capabilities require a Manifest`);
      continue;
    }
    if (card.characterPools !== (card.manifest.componentProfile === 'expanded')) {
      issue(`Card ${card.coreVersion} character pools must match its component profile`);
    }
    const parentVersion = card.manifest.inheritsFrom;
    if (parentVersion) {
      const parent = cardsByCore.get(parentVersion);
      if (!parent?.manifest || !semver.valid(parentVersion) || !semver.lt(parentVersion, parsedCore)) {
        issue(`Card ${card.coreVersion} must inherit from an earlier registered Manifest`);
      }
    }
  }


});

export function assertVersionDefinitionsValid(): void {
  versionDefinitionsSchema.parse(VERSION_DEFINITIONS);
}
