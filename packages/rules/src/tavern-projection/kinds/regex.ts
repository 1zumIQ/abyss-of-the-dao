import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
  type WorkshopTavernRegexV1,
  type WorkshopTavernRegexV2,
} from '@daoyuan/domain/tavern';
import {
  regexEntrySchemaV1 as workshopDymodRegexEntrySchemaV1,
  type RegexEntryV1 as WorkshopDymodRegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';

import type { RegexProjectionFacts, RulesTavernProjection } from './behavior';
import {
  assertSameTavernProjection,
  finding,
  WorkshopTavernOriginalUnrepresentableError,
  issueAt,
  sourceListPath,
  type WorkshopDymodTavernIncompatibilityFinding,
} from './support';

const regexFieldsSchemaV1 = workshopTavernRegexSchemaV1.omit({ id: true, scriptName: true, enabled: true, });
const regexFieldsSchemaV2 = workshopTavernRegexSchemaV2.omit({ id: true, scriptName: true, enabled: true, });

export { workshopDymodRegexEntrySchemaV1 };

export const workshopDymodRegexObservableSourceSchemaV1 =
  workshopDymodRegexEntrySchemaV1.strip();

/**
 * Each Workshop placement and the Tavern source flag it sets, in ascending
 * placement order. The forward projection keeps only which flags are set, so
 * the inverse lists each set flag's placement once, in this order.
 */
const placementSourceFlags = Object.freeze([
  [1, 'userInput'],
  [2, 'aiOutput'],
  [3, 'slashCommand'],
  [5, 'worldInfo'],
  [6, 'reasoning'],
] as const);

function regexFieldsCandidate(
  source: WorkshopDymodRegexEntryV1,
) {
  return {
    findRegex: source.findRegex,
    replaceString: source.replaceString,
    trimStrings: [...source.trimStrings],
    source: Object.fromEntries(placementSourceFlags.map(([placement, flag]) => [
      flag,
      source.placement.includes(placement),
    ])) as Record<typeof placementSourceFlags[number][1], boolean>,
    destination: {
      display: source.markdownOnly,
      prompt: source.promptOnly,
    },
    runOnEdit: source.runOnEdit,
    minDepth: source.minDepth,
    maxDepth: source.maxDepth,
  } as const;
}

export function projectRegexFieldsV1(
  source: WorkshopDymodRegexEntryV1,
): Omit<WorkshopTavernRegexV1, 'id' | 'scriptName' | 'enabled'> {
  return regexFieldsSchemaV1.parse(regexFieldsCandidate(source));
}

function regexProjectionFindings(
  issues: readonly Readonly<{ path: readonly PropertyKey[] }>[],
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  const trimStrings = issueAt(issues, 'trimStrings');
  if (trimStrings) return Object.freeze([finding(
    'regex_trim_strings_out_of_range',
    sourceListPath('trimStrings', trimStrings, 1),
    `Regex trimStrings are limited to ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords} items and ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword} characters per item.`,
  )]);
  return Object.freeze([finding(
    'regex_projection_incompatible',
    [],
    'Regex content cannot be represented by the current Tavern installation contract.',
  )]);
}

export function prepareRegexProjection(
  source: WorkshopDymodRegexEntryV1,
): RegexProjectionFacts {
  return Object.freeze({
    kind: 'regex',
    source,
    target: regexFieldsSchemaV2.safeParse({
      ...regexFieldsCandidate(source),
      substituteRegex: source.substituteRegex,
    }),
  });
}

export const regexTavernProjection: RulesTavernProjection<'regex'> = {
  prepare: (content) => prepareRegexProjection(workshopDymodRegexEntrySchemaV1.parse(content)),
  installabilityFindings: (facts) => (
    facts.target.success ? [] : regexProjectionFindings(facts.target.error.issues)
  ),
  restoreOriginal: ({ tavernRegex }) => restoreRegexSource(tavernRegex),
};

/**
 * The Regex Entry Content whose Tavern projection is `target`: the exact
 * inverse of the forward projection on every field it keeps. The Tavern ID,
 * script name and switch become the content's `id`, `scriptName` and
 * `disabled`, as a built-in Regex's CardManifest `tavernRegex` states them.
 *
 * Fields the forward projection does not keep take fixed values:
 * - `placement` lists each set source flag's placement once, ascending, so
 *   a duplicate or unordered authored list is not reproduced;
 * - `substituteRegex` is `0` for a V1 target, which has no such field and is
 *   only written for content whose mode is `0`.
 *
 * Throws `WorkshopTavernOriginalUnrepresentableError` when no Entry Content
 * projects to `target`.
 */
function restoreRegexSource(
  target: WorkshopTavernRegexV1 | WorkshopTavernRegexV2,
): WorkshopDymodRegexEntryV1 {
  const parsed = 'substituteRegex' in target
    ? workshopTavernRegexSchemaV2.parse(target)
    : { ...workshopTavernRegexSchemaV1.parse(target), substituteRegex: 0 };
  const candidate = workshopDymodRegexEntrySchemaV1.safeParse({
    id: parsed.id,
    scriptName: parsed.scriptName,
    disabled: !parsed.enabled,
    runOnEdit: parsed.runOnEdit,
    findRegex: parsed.findRegex,
    trimStrings: [...parsed.trimStrings],
    replaceString: parsed.replaceString,
    placement: placementSourceFlags
      .filter(([, flag]) => parsed.source[flag])
      .map(([placement]) => placement),
    substituteRegex: parsed.substituteRegex,
    minDepth: parsed.minDepth,
    maxDepth: parsed.maxDepth,
    markdownOnly: parsed.destination.display,
    promptOnly: parsed.destination.prompt,
  });
  if (!candidate.success) throw new WorkshopTavernOriginalUnrepresentableError('regex');
  const { id: _id, scriptName: _scriptName, enabled: _enabled, ...fields } = parsed;
  const projected = prepareRegexProjection(candidate.data).target;
  assertSameTavernProjection('regex', projected.success ? projected.data : null, fields);
  return candidate.data;
}
