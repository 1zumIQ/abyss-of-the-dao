import {
  sanitizedWorkshopFailureSchema,
  type SanitizedWorkshopError,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
  type WorkshopFailureRuntime,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
} from './contract';

const MAX_ERROR_CAUSE_DEPTH = 4;
const MAX_ERROR_LABELS = 16;
const operationalLabelPattern = /^[A-Za-z0-9_.:-]{1,128}$/u;
const registeredErrorKinds: ReadonlySet<string> = new Set([
  'ArtifactDownloadServiceError',
  'AuthoringDraftIntegrityError',
  'AuthoringDraftSliceIntegrityError',
  'CardAnalysisError',
  'DraftMutationRequestError',
  'DraftRevisionConflictError',
  'DymodArchiveError',
  'DymodContentCompilerError',
  'DymodPublicKeyRegistryPreflightError',
  'DymodSignatureVerificationError',
  'DymodSigningKeyIndependenceError',
  'DymodSigningKeyUnavailableError',
  'DymodUnknownSigningKeyError',
  'LegacyPublicationPlanNotConfiguredError',
  'LocalPreviewPackageContentInvariantError',
  'LocalPreviewProposalInvariantError',
  'LocalPreviewViewModelProfileError',
  'LocalSnapshotDecodeError',
  'MaterializedRegistryReadError',
  'MaterializedReleaseDocumentReadError',
  'PackageDraftCreationRollback',
  'PackageSelectionError',
  'PublicationArtifactInputError',
  'PublicationAuthoringSnapshotError',
  'PublicationCanonicalError',
  'PublicationImageVerificationError',
  'PublicationObjectStorageError',
  'PublicationPlanningError',
  'PublicationCleanupDeadlineError',
  'PublicationCleanupFenceLostError',
  'PublicationReleaseProjectionError',
  'PublicationWorkflowBoundaryError',
  'PublicationWorkflowRetryError',
  'RegistryAvailabilityGovernanceError',
  'RegistryAcceptanceError',
  'RegistryCanonicalWireBytesVerificationError',
  'RegistryCardManifestDriftError',
  'RegistryClientProfileLimitExceededError',
  'RegistryImmutableObjectPublicationError',
  'RegistryIndexCompositionError',
  'RegistryProtocolBudgetExceededError',
  'RegistryPublicationPersistenceError',
  'RegistryPublicationServiceError',
  'RegistryReleaseDocumentProjectionError',
  'RegistrySnapshotFreshnessError',
  'RegistrySnapshotLinkageVerificationError',
  'RegistrySnapshotSignatureVerificationError',
  'RegistryNotReadyError',
  'ReleaseDocumentClosureHydrationError',
  'ReleaseDocumentPresentationError',
  'ResolverAdapterInputError',
  'ResourcePathError',
  'ResourceReferenceRewriteError',
  'SnapshotReadOnlyError',
  'StaleActionCommitError',
  'UnsupportedRegistryWireSchemaVersionError',
  'ValidationCanonicalError',
  'ValidationRuleTimeoutError',
  'ValidationRulesetIntegrityError',
  'ValidationWorkflowBoundaryError',
  'ValidationWorkflowRetryError',
  'VerifiedPinnedRegistryIndexRequiredError',
  'VerifiedRegistryIndexRequiredError',
  'WorkshopAuthoringCurrentDraftSourceIntegrityError',
  'WorkshopAuthenticatedResourceReadError',
  'WorkshopAuthoringApiError',
  'WorkshopAuthoringDraftDiffError',
  'WorkshopAuthoringError',
  'WorkshopAuthoringReadModelError',
  'WorkshopAuthoringValidationError',
  'WorkshopBlobBodyTimeoutError',
  'WorkshopBlobConfigurationError',
  'WorkshopBlobOperationTimeoutError',
  'WorkshopBlobPreconditionFailedError',
  'WorkshopBlobProtocolError',
  'WorkshopBlobProviderConfigurationError',
  'WorkshopBlobRateLimitedError',
  'WorkshopBlobReadIntegrityError',
  'WorkshopBlobReadLimitError',
  'WorkshopBrowserJsonResponseTooLargeError',
  'WorkshopDatabaseConfigurationError',
  'WorkshopDataError',
  'WorkshopDraftResolutionPreviewError',
  'WorkshopDymodKeyConfigurationError',
  'WorkshopIdentityError',
  'WorkshopIdentityKeyConfigurationError',
  'WorkshopIdentityKeyIndependenceError',
  'WorkshopImageAssetRuntimeConfigurationError',
  'WorkshopImageError',
  'WorkshopImageRequestProtocolError',
  'WorkshopLegacyPublicationConfigurationError',
  'WorkshopMaterializedRegistryRuntimeConfigurationError',
  'WorkshopModerationError',
  'WorkshopMutationError',
  'WorkshopOperatorRoleGrantError',
  'WorkshopPublicationError',
  'WorkshopPublicationCleanupPreviewRelayError',
  'WorkshopPublicationRuntimeConfigurationError',
  'WorkshopPublicationWorkflowDispatchError',
  'WorkshopPublisherAdministrationError',
  'WorkshopR2ConfigurationError',
  'WorkshopRegistryError',
  'WorkshopRegistryHistoryAdoptionError',
  'WorkshopRegistryMaintenanceError',
  'WorkshopReleaseModerationError',
  'WorkshopReviewError',
  'WorkshopPrivateArtifactReadError',
  'WorkshopProfileMutationContractError',
  'WorkshopProfileMutationRollback',
  'WorkshopPreviewActionSupersededError',
  'WorkshopPreviewBootstrapError',
  'WorkshopPreviewMaintenanceRelayError',
  'WorkshopPreviewRegistryMaintenanceRelayError',
  'WorkshopPreviewReleaseDocumentDeadlineError',
  'WorkshopPreviewReleaseDocumentReadError',
  'WorkshopPreviewSessionTerminatedError',
  'WorkshopPreviewWorkerActionError',
  'WorkshopPreviewWorkerProtocolError',
  'WorkshopRuntimeEnvironmentError',
  'WorkshopRegistrySnapshotUnavailableError',
  'WorkshopResolverSolveCancelledError',
  'WorkshopResolverWorkerError',
  'WorkshopTavernApplyPlanError',
  'WorkshopTavernBridgeActionError',
  'WorkshopTrustedPackageCatalogIntegrityError',
  'WorkshopValidationAdmissionError',
  'WorkshopValidationError',
  'WorkshopConsumerRegistryQueryError',
  'WorkshopConsumerReleaseContentCancelledError',
  'WorkshopConsumerReleaseContentError',
  'WorkshopConsumerReleaseDocumentDeadlineError',
  'WorkshopConsumerReleaseDocumentReadError',
  'WorkshopConsumerReleaseDocumentSnapshotExpiryError',
  'WorkshopLocalPreviewDetailCancelledError',
  'WorkshopLocalPreviewDetailError',
  'UndoUnavailableError',
] as const);
const reportedErrorLevelsSymbol = Symbol.for(
  'daoyuan.workshop.observability.reported-error-levels',
);
type ReportedErrorGlobal = typeof globalThis & {
  [reportedErrorLevelsSymbol]?: WeakMap<object, number>;
};
const boundaryClassificationKinds: ReadonlySet<string> = new Set([
  'WorkshopBlobProtocolError',
  'WorkshopImageRequestProtocolError',
]);

const SAFE_STRING_FIELDS = Object.freeze([
  'code',
  'reason',
  'classification',
  'phase',
  'variableName',
  'environment',
  'trustDomain',
] as const);

function readProperty(value: object, key: PropertyKey): unknown {
  try {
    return Reflect.get(value, key);
  } catch {
    return undefined;
  }
}

function operationalLabel(value: unknown): string | undefined {
  return typeof value === 'string' && operationalLabelPattern.test(value)
    ? value
    : undefined;
}

function projectError(
  error: unknown,
  depth: number,
  ancestors: ReadonlySet<object>,
): SanitizedWorkshopError {
  if (typeof error !== 'object' || error === null) {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
  if (ancestors.has(error)) {
    return Object.freeze({ kind: 'CircularErrorCause' });
  }

  const candidate = error;
  const name = operationalLabel(readProperty(candidate, 'name'));
  const kind = name !== undefined && registeredErrorKinds.has(name)
    ? name
    : 'UnknownFailure';
  if (kind === 'UnknownFailure') {
    return Object.freeze({ kind });
  }

  const projection: Record<string, unknown> = { kind };
  for (const field of SAFE_STRING_FIELDS) {
    const value = operationalLabel(readProperty(candidate, field));
    if (value !== undefined) projection[field] = value;
  }
  if (
    projection.classification === undefined
    && boundaryClassificationKinds.has(kind)
  ) {
    const classification = operationalLabel(readProperty(candidate, 'boundary'));
    if (classification !== undefined) projection.classification = classification;
  }
  const retryable = readProperty(candidate, 'retryable');
  if (typeof retryable === 'boolean') projection.retryable = retryable;

  const invalidVariables = readProperty(candidate, 'invalidVariables');
  if (Array.isArray(invalidVariables)) {
    const safeVariables = invalidVariables
      .slice(0, MAX_ERROR_LABELS)
      .map(operationalLabel)
      .filter((value): value is string => value !== undefined);
    if (safeVariables.length > 0) projection.invalidVariables = safeVariables;
  }

  const cause = readProperty(candidate, 'cause');
  if (depth < MAX_ERROR_CAUSE_DEPTH && cause !== undefined) {
    projection.cause = projectError(
      cause,
      depth + 1,
      new Set([...ancestors, error]),
    );
  }

  return Object.freeze(projection) as SanitizedWorkshopError;
}

export function projectWorkshopError(error: unknown): SanitizedWorkshopError {
  try {
    return projectError(error, 0, new Set());
  } catch {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
}

function createFailureId(): string {
  try {
    return globalThis.crypto.randomUUID();
  } catch {
    return '00000000-0000-4000-8000-000000000000';
  }
}

export function createSanitizedWorkshopFailure(
  error: unknown,
  runtime: WorkshopFailureRuntime,
  context: WorkshopFailureContext,
): SanitizedWorkshopFailure | null {
  try {
    const candidate = {
      schemaVersion: WORKSHOP_FAILURE_SCHEMA_VERSION,
      event: 'workshop.failure',
      failureId: createFailureId(),
      level: context.level ?? (
        context.httpStatus !== undefined && context.httpStatus < 500
          ? 'warning'
          : 'error'
      ),
      runtime,
      boundary: context.boundary,
      subsystem: context.subsystem,
      operation: context.operation,
      ...(context.httpStatus === undefined ? {} : { httpStatus: context.httpStatus }),
      ...(context.httpCode === undefined ? {} : { httpCode: context.httpCode }),
      ...(context.routeType === undefined ? {} : { routeType: context.routeType }),
      ...(context.method === undefined ? {} : { method: context.method }),
      ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
      ...(context.retryable === undefined ? {} : { retryable: context.retryable }),
      error: projectWorkshopError(error),
    };
    const parsed = sanitizedWorkshopFailureSchema.safeParse(candidate);
    return parsed.success ? Object.freeze(parsed.data) : null;
  } catch {
    return null;
  }
}

export function isErrorObject(error: unknown): error is Error {
  try {
    return error instanceof Error;
  } catch {
    return false;
  }
}

function levelWeight(level: 'warning' | 'error' | 'fatal'): number {
  return level === 'warning' ? 1 : level === 'error' ? 2 : 3;
}

function reportedErrorLevels(): WeakMap<object, number> {
  const scope = globalThis as ReportedErrorGlobal;
  return scope[reportedErrorLevelsSymbol] ??= new WeakMap<object, number>();
}

export function markWorkshopErrorReported(
  error: unknown,
  level: 'warning' | 'error' | 'fatal',
): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    const next = levelWeight(level);
    const levels = reportedErrorLevels();
    const previous = levels.get(error) ?? 0;
    if (previous >= next) return true;
    levels.set(error, next);
    return false;
  } catch {
    return false;
  }
}

export function wasWorkshopErrorReported(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    return reportedErrorLevels().has(error);
  } catch {
    return false;
  }
}
