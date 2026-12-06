import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
  type WorkshopTavernRegexV1,
} from '@daoyuan/domain/tavern';
import {
  regexEntrySchemaV1 as workshopDymodRegexEntrySchemaV1,
  type RegexEntryV1 as WorkshopDymodRegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';

import type { RegexProjectionFacts, RulesTavernProjection } from './behavior';
import {
  finding,
  issueAt,
  sourceListPath,
  type WorkshopDymodTavernIncompatibilityFinding,
} from './support';

const regexFieldsSchemaV1 = workshopTavernRegexSchemaV1.omit({ id: true, scriptName: true, enabled: true, });
const regexFieldsSchemaV2 = workshopTavernRegexSchemaV2.omit({ id: true, scriptName: true, enabled: true, });

export { workshopDymodRegexEntrySchemaV1 };

export const workshopDymodRegexObservableSourceSchemaV1 =
  workshopDymodRegexEntrySchemaV1.strip();

function regexFieldsCandidate(
  source: WorkshopDymodRegexEntryV1,
) {
  return {
    findRegex: source.findRegex,
    replaceString: source.replaceString,
    trimStrings: [...source.trimStrings],
    source: {
      userInput: source.placement.includes(1),
      aiOutput: source.placement.includes(2),
      slashCommand: source.placement.includes(3),
      worldInfo: source.placement.includes(5),
      reasoning: source.placement.includes(6),
    },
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
};
