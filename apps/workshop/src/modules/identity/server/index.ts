import 'server-only';

export {
  parseWorkshopIdentityKeyConfigSchema,
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
  WorkshopIdentityKeyConfigurationError,
  type WorkshopIdentityHmacKey,
  type WorkshopIdentityKeyConfig,
  type WorkshopIdentityKeyConfigSchemaResult,
  type WorkshopIdentityKeyEnvironmentVariable,
} from './config';
export {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
  discordSubjectKeySchema,
  type DerivedDiscordSubjectKeyCandidate,
} from './identifiers';
export {
  assertAuthSessionKeyIsIndependent,
  WorkshopIdentityKeyIndependenceError,
} from './key-invariants';
export {
  createDrizzleProfilePersistence,
  type WorkshopDatabaseTransaction,
} from './drizzle-profile-persistence';
export {
  commitWorkshopProfileMutation,
  rollbackWorkshopProfileMutation,
  type WorkshopExistingProfileCallback,
  type WorkshopExistingProfileOutcome,
  type WorkshopExistingProfileResolution,
  type WorkshopMutationDecision,
  type WorkshopProfileCreation,
  type WorkshopProfileLookup,
  type WorkshopProfileMutation,
  type WorkshopProfileMutationInput,
  type WorkshopProfilePersistence,
  type WorkshopProfileResolution,
} from './profile-persistence';
export {
  createWorkshopIdentityService,
  type WorkshopExistingActorOutcome,
  type WorkshopIdentityClock,
  type WorkshopIdentityMutationOutcome,
  type WorkshopIdentityService,
  type WorkshopProfileIdGenerator,
} from './profile-service';
export {
  createWorkshopRequestIdentity,
  type WorkshopRequestIdentity,
} from './request-actor';
export {
  workshopIdentityService,
  workshopRequestIdentity,
} from './runtime';
export { createDrizzleWorkshopRbacPersistence } from './drizzle-rbac-persistence';
export {
  type WorkshopBootstrapAdminRecord,
  type WorkshopBootstrapAdminResult,
  type WorkshopGrantRoleRecord,
  type WorkshopRbacFailure,
  type WorkshopRbacFailureCode,
  type WorkshopRbacPersistence,
  type WorkshopRbacResult,
  type WorkshopRevokeRoleRecord,
  type WorkshopRoleMutationResult,
  type WorkshopStatusMutationRecord,
  type WorkshopStatusMutationResult,
} from './rbac-persistence';
export {
  createWorkshopRbacService,
  type WorkshopRbacClock,
  type WorkshopRbacIdGenerator,
} from './rbac-service';
