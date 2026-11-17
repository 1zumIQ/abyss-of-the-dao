import type { z } from 'zod';

import type {
  WorkshopTavernRegexV2,
  WorkshopTavernWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import type { RegexEntryV1, WorldbookEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { WorkshopDymodTavernIncompatibilityFinding } from './support';

/** The entry kinds Tavern installs; a Character entry installs as a Worldbook entry. */
export type RulesTavernKind = 'worldbook' | 'character' | 'regex';

export type WorkshopDymodTavernInstallabilityInput =
  | Readonly<{
      kind: WorkshopEntityEntryKind;
      content: WorldbookEntryV1;
    }>
  | Readonly<{
      kind: 'regex';
      content: RegexEntryV1;
    }>;

export type WorldbookProjectionTarget = Omit<
  WorkshopTavernWorldbookEntryV2,
  'uid' | 'name' | 'enabled'
>;
export type RegexProjectionTarget = Omit<
  WorkshopTavernRegexV2,
  'id' | 'scriptName' | 'enabled'
>;
export type WorldbookProjectionFacts = Readonly<{
  kind: WorkshopEntityEntryKind;
  source: WorldbookEntryV1;
  target: z.ZodSafeParseResult<WorldbookProjectionTarget>;
}>;
export type RegexProjectionFacts = Readonly<{
  kind: 'regex';
  source: RegexEntryV1;
  target: z.ZodSafeParseResult<RegexProjectionTarget>;
}>;

export type WorkshopDymodTavernProjectionFacts =
  | WorldbookProjectionFacts
  | RegexProjectionFacts;

/** The installability input and facts of one kind. */
type RulesTavernInput<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? Extract<WorkshopDymodTavernInstallabilityInput, { kind: 'regex' }>
    : Extract<WorkshopDymodTavernInstallabilityInput, { kind: WorkshopEntityEntryKind }>;
type RulesTavernFacts<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? RegexProjectionFacts : WorldbookProjectionFacts;

/** What the Tavern projection does differently per installable entry kind. */
export type RulesTavernProjection<Kind extends RulesTavernKind> = Readonly<{
  /** Decodes source content and prepares one target parse for rules and writing. */
  prepare(content: RulesTavernInput<Kind>['content']): RulesTavernFacts<Kind>;
  /** Why prepared content cannot be installed in the supported Tavern API. */
  installabilityFindings(facts: RulesTavernFacts<Kind>): readonly WorkshopDymodTavernIncompatibilityFinding[];
}>;
