import type { z } from 'zod';

import type { WorkshopTavernObservableEntryV2 } from '@daoyuan/domain/tavern/observable';
import type { WorkshopTavernRegexV1, WorkshopTavernRegexV2 } from '@daoyuan/domain/tavern/regex';
import type { WorkshopTavernWorldbookEntryV2 } from '@daoyuan/domain/tavern/worldbook';
import type { WorkshopEntryContent, WorkshopNativeBody } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { WorkshopDymodTavernIncompatibilityFinding } from './support';

/** The entry kinds Tavern installs; a Character entry installs as a Worldbook entry. */
export type RulesTavernKind = WorkshopEntityEntryKind | 'regex';

type ProjectionInput<Kind extends RulesTavernKind> = Readonly<{
  kind: Kind;
  content: WorkshopNativeBody<Kind>;
}>;

export type WorkshopDymodTavernInstallabilityInput =
  | ProjectionInput<WorkshopEntityEntryKind>
  | ProjectionInput<'regex'>;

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
  source: WorkshopNativeBody<'worldbook'>;
  target: z.ZodSafeParseResult<WorldbookProjectionTarget>;
}>;
export type RegexProjectionFacts = Readonly<{
  kind: 'regex';
  source: WorkshopNativeBody<'regex'>;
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
export type WorkshopTavernWorldbookOriginalIdentity = Readonly<
  Pick<WorkshopNativeBody<'worldbook'>, 'id' | 'comment' | 'enabled'>
  & Pick<WorkshopEntryContent<'worldbook'>, 'displayName'>
>;

/** A built-in Worldbook or Character entry's original, as published entity Entry Content. */
export type WorkshopTavernEntityOriginalV1 = WorkshopEntryContent<'worldbook'>;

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
type RulesTavernFacts<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? RegexProjectionFacts : WorldbookProjectionFacts;
type RulesTavernOriginalInput<Kind extends RulesTavernKind> =
  Kind extends 'regex' ? Extract<WorkshopTavernOriginalInput, { kind: 'regex' }>
    : Extract<WorkshopTavernOriginalInput, { kind: WorkshopEntityEntryKind }>;
type RulesTavernOriginal<Kind extends RulesTavernKind> =
  WorkshopEntryContent<Kind>;

/** What the Tavern projection does differently per installable entry kind. */
export type RulesTavernProjection<Kind extends RulesTavernKind> = Readonly<{
  /** Decodes source content and prepares one target parse for rules and writing. */
  prepare(content: WorkshopNativeBody<Kind>): RulesTavernFacts<Kind>;
  /** Why prepared content cannot be installed in the supported Tavern API. */
  installabilityFindings(facts: RulesTavernFacts<Kind>): readonly WorkshopDymodTavernIncompatibilityFinding[];
  /**
   * The published Entry Content whose Tavern projection is the given Tavern
   * value: the exact inverse of `prepare` on every field it keeps.
   */
  restoreOriginal(input: RulesTavernOriginalInput<Kind>): RulesTavernOriginal<Kind>;
}>;
