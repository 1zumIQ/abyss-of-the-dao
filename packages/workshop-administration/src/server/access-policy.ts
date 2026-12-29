import 'server-only';

import { workshopAdministrationDestinationCapability } from '@daoyuan/workshop-administration/domain';
import {
  requireWorkshopCapability,
  WorkshopIdentityError,
  type WorkshopActor,
  type WorkshopCapability,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  hasWorkshopPrimarySession,
  type WorkshopIdentityClock,
  type WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import {
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type WorkshopActorReader = Pick<WorkshopReadOnlyRequestIdentity<unknown>, 'readActor'>;

/**
 * Administration never accepts the embed-session fallback. The verified
 * operator token stands in for a primary session; request identity then
 * authorizes its configured Profile. Run this before resolving
 * administrator-only resource identifiers or invoking RBAC services.
 * The session is verified at the time `now` reads, the system clock by default.
 */
export function requirePrimaryAdministrationSession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  return runPromise(primaryAdministrationSession(request, environment, now));
}

const primaryAdministrationSession = Effect.fn('administration.require-primary-session')(function* (
  request: Request,
  environment: WorkshopEnvironment,
  now: WorkshopIdentityClock | undefined,
): Effect.fn.Return<void, unknown> {
  const operator = verifyWorkshopOperatorBearer(request, environment);
  if (operator.kind === 'verified') return;
  if (
    operator.kind === 'absent'
    && (yield* portStep(() => hasWorkshopPrimarySession(request, environment, now)))
  ) return;
  return yield* Effect.fail(new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified primary Discord session is required for Workshop administration',
  ));
});

const requireAdministrationCapability = Effect.fn('administration.require-capability')(function* (
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment,
  capability: WorkshopCapability,
  deniedMessage: string,
  now: WorkshopIdentityClock | undefined,
): Effect.fn.Return<WorkshopActor, unknown> {
  yield* primaryAdministrationSession(request, environment, now);
  const actor = yield* portStep(() => requestIdentity.readActor(request, environment));
  if (!actor) return yield* Effect.fail(new WorkshopIdentityError('FORBIDDEN', deniedMessage));
  requireWorkshopCapability(actor, capability);
  return actor;
});

export function requireCardManifestAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  return runPromise(Effect.asVoid(requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    workshopAdministrationDestinationCapability('card-manifests'),
    'Workshop administration permission is required',
    now,
  )));
}

/** Script Review's Agent settings are shown only to current active administrators with a primary session. */
export function requireScriptReviewAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  return runPromise(Effect.asVoid(requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    'manage_script_review',
    'Script Review administration permission is required',
    now,
  )));
}

/** The authorized administrator's publisher ID also identifies the sender. */
export function requireNotificationAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<string> {
  return runPromise(Effect.map(requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    workshopAdministrationDestinationCapability('notifications'),
    'Notification administration permission is required',
    now,
  ), (actor) => actor.publisherId));
}

const wikiCapability = workshopAdministrationDestinationCapability('wiki');
const wikiDenied = 'Workshop moderation permission is required';

/** Returns the authorized moderator or administrator profile ID for Wiki operations. */
export function requireWikiContentAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<string> {
  return runPromise(Effect.map(requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    wikiCapability,
    wikiDenied,
    now,
  ), (actor) => actor.profileId));
}

/** Reads Wiki data in the snapshot that authorizes the moderator. */
export function readAsWikiModerator<Transaction, Result>(
  request: Request,
  requestIdentity: Pick<WorkshopRequestIdentity<Transaction>, 'withExistingActor'>,
  environment: WorkshopEnvironment,
  read: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  now?: WorkshopIdentityClock,
): Promise<Result> {
  return runPromise(Effect.gen(function* () {
    yield* primaryAdministrationSession(request, environment, now);
    const outcome = yield* portStep(() => requestIdentity.withExistingActor(request, (actor, transaction) => {
      requireWorkshopCapability(actor, wikiCapability);
      return read(actor, transaction);
    }, environment));
    if (!outcome) return yield* Effect.fail(new WorkshopIdentityError('FORBIDDEN', wikiDenied));
    return outcome.result;
  }));
}
