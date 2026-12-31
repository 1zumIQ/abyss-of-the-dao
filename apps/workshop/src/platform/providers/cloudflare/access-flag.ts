import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@daoyuan/workshop-governance/access/server';

import { reportStandingFailure } from '@/platform/observability/standing-failure';

/**
 * Editor script entry availability. It lives beside the access flag in each
 * environment's existing Workshop Flagship App and controls only the Editor's
 * script creation, import and editing entrypoints.
 */
export const WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY = 'workshop-editor-scripts';

/**
 * Script Review availability, beside the access flag in each environment's
 * Workshop Flagship App. It admits new analysis and shows the review page's
 * analysis; analysis already admitted still runs and settles.
 */
const WORKSHOP_SCRIPT_REVIEW_FLAG_KEY = 'workshop-script-review';

/**
 * Wiki generation availability, beside the access flag in each environment's
 * Workshop Flagship App. It is evaluated with the package ID, so a rule can
 * admit one package before all of them; runs already started still finish.
 */
const WORKSHOP_WIKI_GENERATION_FLAG_KEY = 'workshop-wiki-generation';

type WorkshopFlagshipBinding = Readonly<{
  getBooleanDetails(
    flagKey: string,
    defaultValue: boolean,
    context?: Readonly<Record<string, string | number | boolean>>,
  ): Promise<Readonly<{
    value: boolean;
    errorCode?: string;
  }>>;
}>;

/** `code` is Flagship's own error code, present when it answered with one. */
class WorkshopFlagEvaluationError extends Data.TaggedError('WorkshopFlagEvaluationError')<{
  readonly reason: 'binding_missing' | 'evaluation_rejected' | 'evaluation_failed';
  readonly flagKey: string;
  readonly code?: string;
  readonly cause?: unknown;
}> {
  override readonly message = `Flagship could not evaluate ${this.flagKey}: ${this.reason}`;
}

const evaluateFlag = Effect.fn('workshop.access-flag.evaluate')(function* (
  flags: WorkshopFlagshipBinding | undefined,
  flagKey: string,
  context?: Readonly<Record<string, string>>,
) {
  if (!flags) return yield* Effect.fail(new WorkshopFlagEvaluationError({ reason: 'binding_missing', flagKey }));
  const details = yield* portStep(() => flags.getBooleanDetails(flagKey, false, context)).pipe(
    Effect.mapError((cause) => new WorkshopFlagEvaluationError({ reason: 'evaluation_rejected', flagKey, cause })),
  );
  if (details.errorCode !== undefined) {
    return yield* Effect.fail(new WorkshopFlagEvaluationError({
      reason: 'evaluation_failed', flagKey, code: details.errorCode,
    }));
  }
  return details.value;
});

export function evaluateWorkshopAccessFlag(
  flags: WorkshopFlagshipBinding | undefined,
  verifiedDiscordId: string | undefined,
): Promise<boolean> {
  return runPromise(evaluateFlag(
    flags,
    WORKSHOP_ACCESS_FLAG_KEY,
    verifiedDiscordId === undefined ? undefined : { userId: verifiedDiscordId },
  ));
}

/** A feature flag that an unavailable binding or failed evaluation turns off, with a warning that names the flag. */
export function evaluateWorkshopFeatureFlag(
  flags: WorkshopFlagshipBinding | undefined,
  flagKey: string,
  context?: Readonly<Record<string, string>>,
): Promise<boolean> {
  return runPromise(evaluateFlag(flags, flagKey, context).pipe(Effect.catch((error) => Effect.sync(() => {
    reportStandingFailure(error, {
      boundary: 'http',
      subsystem: 'identity',
      operation: 'evaluate_feature_flag',
      subject: flagKey,
    });
    return false;
  }))));
}

/** An unavailable binding or failed evaluation closes only the script entrypoints. */
export function evaluateWorkshopEditorScriptsFlag(
  flags: WorkshopFlagshipBinding | undefined,
): Promise<boolean> {
  return evaluateWorkshopFeatureFlag(flags, WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY);
}

/** An unavailable binding or failed evaluation turns Script Review off. */
export function evaluateWorkshopScriptReviewFlag(
  flags: WorkshopFlagshipBinding | undefined,
): Promise<boolean> {
  return evaluateWorkshopFeatureFlag(flags, WORKSHOP_SCRIPT_REVIEW_FLAG_KEY);
}

/** An unavailable binding or failed evaluation starts no Wiki generation for the package. */
export function evaluateWorkshopWikiGenerationFlag(
  flags: WorkshopFlagshipBinding | undefined,
  packageId: string,
): Promise<boolean> {
  return evaluateWorkshopFeatureFlag(flags, WORKSHOP_WIKI_GENERATION_FLAG_KEY, { packageId });
}
