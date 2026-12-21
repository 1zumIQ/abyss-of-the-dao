import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import semver from 'semver';
import { z } from 'zod';

import { cardSourceNameSchema } from '@daoyuan/content/versioning/card-identity';
import { cardSourceIdKey, cardSourceLocatorKey, type CardSourceLocator } from '@daoyuan/domain/card-manifest';
import {
  VERSION_DEFINITIONS,
  getCardManifestCoreVersionLineage,
  getCardManifestRegistration,
} from '@daoyuan/content/versioning/cards';

import { extractOpeningSourceData, OPENING_CREATOR_GREETING } from '@daoyuan/card-data/opening/build';
import { matchReviewedCardEntries } from '../manifests/build/builtin-entry-registry';
import { planReviewedCardSource } from '../manifests/build/reviewed-source-plan';
import { buildWorkshopCharacterPoolArtifacts, cardSourceJsonSchema, readCardSourceLocators } from '../manifests/build/source-builder';

/**
 * Whether a new exact card can inherit a registered card's reviewed
 * identities and capabilities. `passed`/`failed` checks are decided
 * mechanically from the sources and the reviewed registry; `review` checks
 * are facts a maintainer must judge (removed identities, changed pools,
 * opening data or runtime scripts). Card content is compared, never run.
 */
export type CompatibilityCheck = Readonly<{
  name: string;
  status: 'passed' | 'failed' | 'review';
  detail: string;
  items?: readonly string[];
}>;

function describe(locator: CardSourceLocator): string {
  return `${locator.sourceType} ${locator.sourceId} ${locator.sourceName}`;
}

function attempt<T>(run: () => T): Readonly<{ value: T; error?: undefined } | { value?: undefined; error: string }> {
  try {
    return { value: run() };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export function reviewDigest(checks: readonly CompatibilityCheck[]): string | null {
  const review = checks.filter(({ status }) => status === 'review').map(({ name, items }) => ({ name, items: items ?? [] }));
  return review.length === 0 ? null : `sha256:${createHash('sha256').update(JSON.stringify(review)).digest('hex')}`;
}

export function checkCardCompatibility(request: Readonly<{
  from: string;
  fromSource: unknown;
  /** The new exact version; it may not be registered yet. */
  to: string;
  toSource: unknown;
}>): readonly CompatibilityCheck[] {
  const checks: CompatibilityCheck[] = [];
  const parent = getCardManifestRegistration(request.from);
  const parentCard = VERSION_DEFINITIONS.cards.find(({ coreVersion }) => coreVersion === request.from);
  if (!parent || !parentCard) {
    return [{ name: 'parent-manifest', status: 'failed', detail: `${request.from} is not a registered CardManifest card` }];
  }
  const from = parent.coreVersion;
  const parsed = cardSourceJsonSchema.safeParse(request.toSource);
  if (!parsed.success) {
    return [{
      name: 'source-schema',
      status: 'failed',
      detail: 'The source does not satisfy the CardManifest source contract',
      items: parsed.error.issues.slice(0, 20).map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }];
  }
  const source = parsed.data;
  checks.push({ name: 'source-schema', status: 'passed', detail: 'Worldbook and Regex entries satisfy the CardManifest source contract' });

  const otherNames: readonly string[] = VERSION_DEFINITIONS.cards.filter(({ coreVersion }) => coreVersion !== request.to)
    .flatMap(({ formalName, aliases }) => [formalName, ...aliases]);
  const nameValid = cardSourceNameSchema.safeParse(source.data.name).success;
  checks.push(!nameValid || otherNames.includes(source.data.name)
    ? { name: 'formal-name', status: 'failed', detail: `data.name ${JSON.stringify(source.data.name)} is invalid or already identifies another card` }
    : { name: 'formal-name', status: 'passed', detail: `data.name ${JSON.stringify(source.data.name)} is a new exact identity` });

  const parentSource = cardSourceJsonSchema.parse(request.fromSource);
  const { plan: parentPlan, characterPoolArtifacts } = planReviewedCardSource(parentSource, from);
  const parentEntries = parentPlan.entries.flatMap((entry) => (entry.provenance === 'source-backed' ? [entry] : []));

  // The identities the new card resolves when it inherits from the parent.
  const sourceLocators = new Map(readCardSourceLocators(source, semver.gte(request.to, '5.4.0'))
    .map((locator) => [cardSourceLocatorKey(locator), locator]));
  const target = getCardManifestRegistration(request.to);
  const lineage = [
    ...(target ? [target.coreVersion] : []),
    ...getCardManifestCoreVersionLineage(from),
  ];
  const mapped = matchReviewedCardEntries(new Set(sourceLocators.keys()), lineage);
  const locatorsByEntry = new Map<string, string[]>();
  for (const [key, entry] of mapped) locatorsByEntry.set(entry.entryId, [...(locatorsByEntry.get(entry.entryId) ?? []), key]);
  const ambiguous = [...locatorsByEntry].filter(([, keys]) => keys.length > 1).map(([entryId, keys]) => `${entryId}: ${keys.join(', ')}`);
  checks.push(ambiguous.length > 0
    ? { name: 'identity-uniqueness', status: 'failed', detail: 'A reviewed identity resolves to more than one source entry', items: ambiguous }
    : { name: 'identity-uniqueness', status: 'passed', detail: 'Every inherited identity resolves to one source entry' });

  const unbound = [...sourceLocators].filter(([key]) => !mapped.has(key)).map(([, locator]) => describe(locator));
  checks.push(unbound.length > 0
    ? {
        name: 'source-coverage',
        status: 'failed',
        detail: 'Source entries without a reviewed built-in identity; bind them in builtin-entry-registry.json before generation',
        items: unbound,
      }
    : { name: 'source-coverage', status: 'passed', detail: `All ${sourceLocators.size} non-placeholder source entries resolve to reviewed identities` });

  const mappedIds = new Set([...mapped.values()].map(({ entryId }) => entryId));
  const byId = new Map([...sourceLocators.values()].map((locator) => [cardSourceIdKey(locator.sourceType, locator.sourceId), locator]));
  const byName = new Map([...sourceLocators.values()].map((locator) => [`${locator.sourceType}:${locator.sourceName}`, locator]));
  const dropped = parentEntries.filter(({ entryId }) => !mappedIds.has(entryId)).map(({ entryId, sourceLocator }) => {
    const sameId = byId.get(cardSourceIdKey(sourceLocator.sourceType, sourceLocator.sourceId));
    const sameName = byName.get(`${sourceLocator.sourceType}:${sourceLocator.sourceName}`);
    const hint = sameId ? `renamed to ${sameId.sourceName}` : sameName ? `now ${sameName.sourceType} ${sameName.sourceId}` : 'removed';
    return `${entryId} (${describe(sourceLocator)}): ${hint}`;
  });
  checks.push(dropped.length > 0
    ? {
        name: 'inherited-identities',
        status: 'review',
        detail: `${dropped.length} of ${parentEntries.length} ${from} identities do not survive; bind renamed entries or accept their removal`,
        items: dropped,
      }
    : { name: 'inherited-identities', status: 'passed', detail: `All ${parentEntries.length} ${from} identities survive with exact locators` });

  if (parentCard.characterPools && characterPoolArtifacts) {
    const parentPools = characterPoolArtifacts.legacyPools;
    const pools = attempt(() => buildWorkshopCharacterPoolArtifacts(source, from, mapped.values()).legacyPools);
    checks.push(pools.error !== undefined
      ? { name: 'character-pools', status: 'failed', detail: `Character-pool injection Regexes cannot be inherited: ${pools.error}` }
      : isDeepStrictEqual(pools.value, parentPools)
        ? { name: 'character-pools', status: 'passed', detail: 'The eight character-pool injection Regexes and their pools are unchanged' }
        : {
            name: 'character-pools',
            status: 'review',
            detail: 'Character-pool injection Regexes still bind, but their pools changed',
            items: pools.value.flatMap((pool, slot) => (isDeepStrictEqual(pool, parentPools[slot]) ? [] : [`slot ${slot + 1}`])),
          });
  }

  if (parentCard.opening) {
    const parentOpening = extractOpeningSourceData(request.fromSource);
    const opening = attempt(() => extractOpeningSourceData(request.toSource));
    // The Creator opens only in a card that lists its greeting exactly.
    const greetings = z.object({ data: z.object({ alternate_greetings: z.array(z.unknown()) }) }).safeParse(request.toSource);
    const greeting = greetings.success && greetings.data.data.alternate_greetings.includes(OPENING_CREATOR_GREETING);
    checks.push(opening.error !== undefined
      ? { name: 'opening', status: 'failed', detail: `Opening source data no longer satisfies its contract: ${opening.error}` }
      : !greeting
        ? { name: 'opening', status: 'failed', detail: `data.alternate_greetings no longer lists the Creator greeting ${OPENING_CREATOR_GREETING}` }
      : isDeepStrictEqual(opening.value, parentOpening)
        ? { name: 'opening', status: 'passed', detail: 'Opening source data parses and is unchanged' }
        : {
            name: 'opening',
            status: 'review',
            detail: 'Opening source data parses with the current contract but changed',
            items: Object.keys(opening.value).filter((key) => !isDeepStrictEqual(
              (opening.value as Record<string, unknown>)[key],
              (parentOpening as Record<string, unknown>)[key],
            )),
          });
  }

  const before = parentSource.data.extensions;
  const after = source.data.extensions;
  const runtimeChanges = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => key !== 'regex_scripts' && !isDeepStrictEqual(before[key], after[key]))
    .sort();
  checks.push(runtimeChanges.length > 0
    ? {
        name: 'runtime-protocol',
        status: 'review',
        detail: 'Card extensions outside Regexes changed (source scripts, variables or settings); review runtime and protocol assumptions',
        items: runtimeChanges.map((key) => `data.extensions.${key}`),
      }
    : { name: 'runtime-protocol', status: 'passed', detail: 'Source scripts, variables and other card extensions are unchanged' });

  const executionMode = (script: typeof source.data.extensions.regex_scripts[number]) => JSON.stringify([
    script.placement, script.promptOnly ?? false, script.markdownOnly ?? false, script.runOnEdit ?? false,
  ]);
  const knownModes = new Set(parentSource.data.extensions.regex_scripts.map(executionMode));
  const newModes = source.data.extensions.regex_scripts.filter((script) => !knownModes.has(executionMode(script)))
    .map((script) => `${script.scriptName} (${script.id})`);
  checks.push(newModes.length > 0
    ? { name: 'regex-execution', status: 'review', detail: 'Regexes use a placement or execution mode the parent card does not', items: newModes }
    : { name: 'regex-execution', status: 'passed', detail: 'Every Regex uses a placement and execution mode the parent card already uses' });

  return checks;
}
