import { defineRule, defineRuleset, runRulesetSync } from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import {
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  createWorkshopTavernObservableEntryV1,
  createWorkshopTavernObservableEntryV2,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernRegexV1,
  type WorkshopTavernRegexV2,
  type WorkshopTavernWorldbookEntryV1,
  type WorkshopTavernWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';

import { rulesTavernProjection } from './kinds';
import type {
  RegexProjectionFacts,
  RegexProjectionTarget,
  WorkshopDymodTavernInstallabilityInput,
  WorkshopDymodTavernProjectionFacts,
  WorldbookProjectionFacts,
  WorldbookProjectionTarget,
} from './kinds/behavior';
import {
  prepareRegexProjection,
  projectRegexFieldsV1,
  workshopDymodRegexEntrySchemaV1,
  workshopDymodRegexObservableSourceSchemaV1,
} from './kinds/regex';
import type { WorkshopDymodTavernIncompatibilityFinding } from './kinds/support';
import {
  isLegacyWorldbookV1Source,
  prepareWorldbookProjection,
  projectWorldbookFieldsV1,
  workshopDymodWorldbookEntrySchemaV1,
  workshopDymodWorldbookObservableSourceSchemaV1,
} from './kinds/worldbook';

const worldbookProjectionSchemaV1 = workshopTavernWorldbookEntrySchemaV1.omit({ uid: true });
const worldbookProjectionSchemaV2 = workshopTavernWorldbookEntrySchemaV2.omit({ uid: true });

export type {
  WorkshopDymodTavernInstallabilityInput,
  WorkshopDymodTavernProjectionFacts,
} from './kinds/behavior';
export type {
  WorkshopDymodTavernIncompatibilityCode,
  WorkshopDymodTavernIncompatibilityFinding,
} from './kinds/support';

type WorkshopDymodWorldbookEntryV1 = z.infer<typeof workshopDymodWorldbookEntrySchemaV1>;
type WorkshopDymodRegexEntryV1 = z.infer<typeof workshopDymodRegexEntrySchemaV1>;

export class WorkshopDymodTavernIncompatibilityError extends TypeError {
  readonly findings: readonly WorkshopDymodTavernIncompatibilityFinding[];

  constructor(findings: readonly WorkshopDymodTavernIncompatibilityFinding[], options?: ErrorOptions) {
    super('Workshop entry uses settings unavailable in the supported Tavern API', options);
    this.name = 'WorkshopDymodTavernIncompatibilityError';
    this.findings = Object.freeze([...findings]);
  }
}

function incompatible(
  findings: readonly WorkshopDymodTavernIncompatibilityFinding[],
): never {
  throw new WorkshopDymodTavernIncompatibilityError(findings);
}

/**
 * Projects only behavior that the normalized Tavern reader can observe.
 * Source locators, labels, switches, and lossless-only source fields are
 * intentionally absent so this projection can be used as a stable identity.
 */
export function projectWorkshopDymodWorldbookObservableV1(
  rawSource: unknown,
): WorkshopTavernObservableEntryV1 {
  const source = workshopDymodWorldbookObservableSourceSchemaV1.parse(rawSource);
  return createWorkshopTavernObservableEntryV1({
    kind: 'worldbook',
    content: projectWorldbookFieldsV1(source),
  });
}

export function projectWorkshopDymodWorldbookObservableV2(
  rawSource: unknown,
): WorkshopTavernObservableEntryV2 {
  const source = workshopDymodWorldbookObservableSourceSchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return createWorkshopTavernObservableEntryV2({
    kind: 'worldbook',
    content: projection.target,
  });
}

/**
 * The raw character reader exposes substitution mode, so it participates in
 * behavior identity even though the baseline package writer still supports 0.
 */
export function projectWorkshopDymodRegexObservableV1(
  rawSource: unknown,
): WorkshopTavernObservableEntryV1 {
  const source = workshopDymodRegexObservableSourceSchemaV1.parse(rawSource);
  return createWorkshopTavernObservableEntryV1({
    kind: 'regex',
    content: {
      ...projectRegexFieldsV1(source),
      substituteRegex: source.substituteRegex,
    },
  });
}

export function projectWorkshopDymodRegexObservableV2(
  rawSource: unknown,
): WorkshopTavernObservableEntryV2 {
  const source = workshopDymodRegexObservableSourceSchemaV1.parse(rawSource);
  const projection = resolveRegexFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return createWorkshopTavernObservableEntryV2({
    kind: 'regex',
    content: projection.target,
  });
}

type ProjectionResult<T> =
  | Readonly<{
      success: true;
      target: T;
      findings: readonly [];
    }>
  | Readonly<{
      success: false;
      findings: readonly WorkshopDymodTavernIncompatibilityFinding[];
    }>;

/** Decodes source content and prepares one target parse for rules and writing. */
export function prepareWorkshopDymodTavernProjection(
  input: Extract<WorkshopDymodTavernInstallabilityInput, { kind: 'regex' }>,
): RegexProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: Extract<
    WorkshopDymodTavernInstallabilityInput,
    { kind: WorkshopEntityEntryKind }
  >,
): WorldbookProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: WorkshopDymodTavernInstallabilityInput,
): WorkshopDymodTavernProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: WorkshopDymodTavernInstallabilityInput,
): WorkshopDymodTavernProjectionFacts {
  return rulesTavernProjection(input.kind).prepare(input.content);
}

export const tavernInstallabilityRule = defineRule<
  WorkshopDymodTavernProjectionFacts,
  WorkshopDymodTavernIncompatibilityFinding
>({
  ruleId: 'tavern.installability',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (facts) => rulesTavernProjection(facts.kind).installabilityFindings(facts),
});

export const tavernInstallabilityCheckRuleset = defineRuleset({
  rulesetVersion: 'tavern-installability-check.v1',
  rules: [{ definition: tavernInstallabilityRule, severity: 'error' }],
});

// Installation deliberately selects no author-only character naming policy.
export const tavernInstallationRuleset = defineRuleset({
  rulesetVersion: 'tavern-installation.v1',
  rules: [{ definition: tavernInstallabilityRule, severity: 'error' }],
});

function checkedProjection<Target>(
  facts: WorkshopDymodTavernProjectionFacts,
  target: z.ZodSafeParseResult<Target>,
): ProjectionResult<Target> {
  const result = runRulesetSync(tavernInstallationRuleset, facts);
  const findings = result.results.flatMap((rule) => rule.findings);
  if (result.summary.gate === 'blocked') {
    return Object.freeze({ success: false, findings: Object.freeze(findings) });
  }
  if (!target.success) {
    throw new TypeError('Workshop Tavern projection rule did not reject an invalid target');
  }
  return Object.freeze({
    success: true,
    target: target.data,
    findings: Object.freeze([]) as readonly [],
  });
}

function resolveWorldbookFieldsV2(
  source: WorkshopDymodWorldbookEntryV1,
): ProjectionResult<WorldbookProjectionTarget> {
  const facts = prepareWorldbookProjection(source, 'worldbook');
  return checkedProjection(facts, facts.target);
}

function resolveRegexFieldsV2(
  source: WorkshopDymodRegexEntryV1,
): ProjectionResult<RegexProjectionTarget> {
  const facts = prepareRegexProjection(source);
  return checkedProjection(facts, facts.target);
}

export function projectWorkshopDymodWorldbookToTavernV1(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  if (!isLegacyWorldbookV1Source(source)) {
    throw new TypeError(
      'Workshop entry uses settings unavailable in Tavern Worldbook V1',
    );
  }
  const projected = worldbookProjectionSchemaV1
    .parse({
      name: marker,
      enabled,
      ...projectWorldbookFieldsV1(source),
    });
  return projected;
}

export function projectWorkshopDymodWorldbookToTavernV2(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV2, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return worldbookProjectionSchemaV2.parse({
    name: marker,
    enabled,
    ...projection.target,
  });
}

/**
 * Reconstructs the shape written by the shipped V1 projector after the
 * current reader normalizes its absent group fields. A non-null result is
 * only possible when the signed source was representable by that writer.
 */
export function projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV2, 'uid'> | null {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  if (!isLegacyWorldbookV1Source(source)) return null;

  return worldbookProjectionSchemaV2.parse({
    name: marker,
    enabled,
    ...projectWorldbookFieldsV1(source),
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  });
}

export function projectWorkshopDymodRegexToTavernV1(
  rawSource: WorkshopDymodRegexEntryV1,
  marker: string,
  id: string,
  enabled: boolean,
): WorkshopTavernRegexV1 {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  if (source.substituteRegex !== 0) {
    throw new TypeError(
      'Workshop entry uses settings unavailable in Tavern Regex V1',
    );
  }
  return workshopTavernRegexSchemaV1.parse({
    id,
    scriptName: marker,
    enabled,
    ...projectRegexFieldsV1(source),
  });
}

export function projectWorkshopDymodRegexToTavernV2(
  rawSource: WorkshopDymodRegexEntryV1,
  marker: string,
  id: string,
  enabled: boolean,
): WorkshopTavernRegexV2 {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  const projection = resolveRegexFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return workshopTavernRegexSchemaV2.parse({
    id,
    scriptName: marker,
    enabled,
    ...projection.target,
  });
}
