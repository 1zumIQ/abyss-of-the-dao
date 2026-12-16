import type { z } from 'zod';

import type {
  WorkshopTavernObservableEntryV2,
  WorkshopTavernRegexV1,
  WorkshopTavernRegexV2,
  WorkshopTavernWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import type {
  RegexEntryV1,
  WorldbookEntryV1,
  publishedWorldbookEntitySchemaV1,
} from '@daoyuan/domain/entry-content/kind-content';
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

/**
 * What a Tavern Worldbook entry states outside its behavior, for restoring a
 * built-in entry's original: its UID, name and switch, which become the
 * body's `id`, `comment` and `enabled`, and the entity's `displayName`,
 * which Tavern does not have.
 */
export type WorkshopTavernWorldbookOriginalIdentity = Readonly<{
  id: number;
  comment: string;
  enabled: boolean;
  displayName: string;
}>;

/** A built-in Worldbook or Character entry's original, as published entity Entry Content. */
export type WorkshopTavernEntityOriginalV1 = z.infer<typeof publishedWorldbookEntitySchemaV1>;

/** The Tavern value a built-in entry's original is restored from. */
export type WorkshopTavernOriginalInput =
  | Readonly<{
      kind: WorkshopEntityEntryKind;
      observable: Extract<WorkshopTavernObservableEntryV2, Readonly<{ kind: 'worldbook' }>>;
      identity: WorkshopTavernWorldbookOriginalIdentity;
    }>
  | Readonly<{
      kind: 'regex';
      /** A CardManifest `tavernRegex`, or a current Tavern Regex. */
      tavernRegex: WorkshopTavernRegexV1 | WorkshopTavernRegexV2;
    }>;

/** The installability input and facts of one kind. */
type RulesTavernInput<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? Extract<WorkshopDymodTavernInstallabilityInput, { kind: 'regex' }>
    : Extract<WorkshopDymodTavernInstallabilityInput, { kind: WorkshopEntityEntryKind }>;
type RulesTavernFacts<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? RegexProjectionFacts : WorldbookProjectionFacts;
type RulesTavernOriginalInput<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? Extract<WorkshopTavernOriginalInput, { kind: 'regex' }>
    : Extract<WorkshopTavernOriginalInput, { kind: WorkshopEntityEntryKind }>;
type RulesTavernOriginal<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? RegexEntryV1 : WorkshopTavernEntityOriginalV1;

/** What the Tavern projection does differently per installable entry kind. */
export type RulesTavernProjection<Kind extends RulesTavernKind> = Readonly<{
  /** Decodes source content and prepares one target parse for rules and writing. */
  prepare(content: RulesTavernInput<Kind>['content']): RulesTavernFacts<Kind>;
  /** Why prepared content cannot be installed in the supported Tavern API. */
  installabilityFindings(facts: RulesTavernFacts<Kind>): readonly WorkshopDymodTavernIncompatibilityFinding[];
  /**
   * The published Entry Content whose Tavern projection is the given Tavern
   * value: the exact inverse of `prepare` on every field it keeps.
   */
  restoreOriginal(input: RulesTavernOriginalInput<Kind>): RulesTavernOriginal<Kind>;
}>;
