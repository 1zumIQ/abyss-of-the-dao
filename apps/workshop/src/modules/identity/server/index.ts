import 'server-only';

export {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
  WorkshopIdentityKeyConfigurationError,
} from './config';
export {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
} from './identifiers';
export {
  createDrizzleProfilePersistence,
  type WorkshopDatabaseTransaction,
} from './drizzle-profile-persistence';
export {
  commitWorkshopProfileMutation,
  type WorkshopExistingProfileCallback,
  type WorkshopProfileMutation,
} from './profile-persistence';
export {
  createWorkshopIdentityService,
  type WorkshopExistingActorOutcome,
} from './profile-service';
export {
  createWorkshopRequestIdentity,
  hasWorkshopPrimarySession,
  hasWorkshopSession,
  type WorkshopReadOnlyRequestIdentity,
  type WorkshopRequestIdentity,
} from './request-actor';
export {
  createWorkshopIdentityRuntime,
} from './runtime';
export {
  createDrizzleAdminBootstrapPersistence,
} from './drizzle-rbac-persistence';
export {
  createWorkshopAdminBootstrapService,
} from './rbac-service';
export {
  createDrizzlePublisherAdministrationPersistence,
  createDrizzleOperatorRoleGrantPersistence,
} from './publisher-administration/drizzle-persistence';
export {
  createWorkshopOperatorRoleGrantService,
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  type WorkshopOperatorRoleGrantOutcome,
} from './operator-role-grant';
export {
  createWorkshopPublisherAdministrationService,
  type WorkshopPublisherAdministrationService,
} from './publisher-administration/service';
