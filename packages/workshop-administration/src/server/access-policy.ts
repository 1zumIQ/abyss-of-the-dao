import 'server-only';

import {
  requireWorkshopCapability,
  WorkshopIdentityError,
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

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type WorkshopActorReader = Pick<WorkshopReadOnlyRequestIdentity<unknown>, 'readActor'>;

/**
 * Administration never accepts the embed-session fallback. The verified
 * operator token stands in for a primary session; request identity then
 * authorizes its configured Profile. Run this before resolving
 * administrator-only resource identifiers or invoking RBAC services.
 * The session is verified at the time `now` reads, the system clock by default.
 */
export async function requirePrimaryAdministrationSession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  const operator = verifyWorkshopOperatorBearer(request, environment);
  if (operator.kind === 'verified') return;
  if (operator.kind === 'absent' && await hasWorkshopPrimarySession(request, environment, now)) return;
  throw new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified primary Discord session is required for Workshop administration',
  );
}

async function requireAdministrationCapability(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment,
  capability: WorkshopCapability,
  deniedMessage: string,
  now: WorkshopIdentityClock | undefined,
): Promise<string> {
  await requirePrimaryAdministrationSession(request, environment, now);
  const actor = await requestIdentity.readActor(request, environment);
  if (!actor) throw new WorkshopIdentityError('FORBIDDEN', deniedMessage);
  requireWorkshopCapability(actor, capability);
  return actor.profileId;
}

export async function requireCardManifestAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  await requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    'manage_dlc',
    'Workshop administration permission is required',
    now,
  );
}

/** Script Review's Agent settings are shown only to current active administrators with a primary session. */
export async function requireScriptReviewAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  await requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    'manage_script_review',
    'Script Review administration permission is required',
    now,
  );
}

/** Notifications are managed by current active administrators with a primary session. */
export async function requireNotificationAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<void> {
  await requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    'manage_notifications',
    'Notification administration permission is required',
    now,
  );
}

/** Returns the authorized moderator or administrator profile ID for Wiki operations. */
export function requireWikiContentAdministrationAccess(
  request: Request,
  requestIdentity: WorkshopActorReader,
  environment: WorkshopEnvironment = process.env,
  now?: WorkshopIdentityClock,
): Promise<string> {
  return requireAdministrationCapability(
    request,
    requestIdentity,
    environment,
    'moderate_packages',
    'Workshop moderation permission is required',
    now,
  );
}
