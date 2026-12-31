'use client';

import type { RegistryPreviewClosureBudgetUsageV1 } from '@daoyuan/domain/registry/snapshot';
import type {
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernFailureEvidence,
  WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';

import type { WorkshopPreviewImportStage } from '@daoyuan/previewer/domain/errors';

import type { WorkshopPreviewIncompleteCheck, WorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/protocol';
import type {
  WorkshopLocalPreviewDetailErrorCode,
} from '@daoyuan/previewer/worker/detail-protocol';
import type {
  WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import { projectWorkshopError } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

const WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES = Object.freeze({
  'browser-capabilities': 'BROWSER_CAPABILITIES_MISSING',
  'session-module-load': 'SESSION_MODULE_LOAD_FAILED',
  'session-create': 'SESSION_CREATE_FAILED',
  'worker-construction': 'WORKER_CONSTRUCTION_FAILED',
  'worker-load': 'WORKER_LOAD_FAILED',
  'worker-runtime': 'WORKER_RUNTIME_FAILED',
  'worker-communication': 'WORKER_COMMUNICATION_FAILED',
  'registry-load': 'REGISTRY_LOAD_FAILED',
  'worker-bootstrap': 'WORKER_BOOTSTRAP_FAILED',
} as const);

export type WorkshopPreviewBootstrapStage =
  keyof typeof WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES;

type WorkshopPreviewBootstrapFailureCode =
  typeof WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES[
    WorkshopPreviewBootstrapStage
  ];

type WorkshopPreviewBootstrapErrorOptions = Readonly<{
  cause?: unknown;
  failureId?: string | null;
  reportedByServer?: boolean;
  workerFailure?: WorkshopPreviewWorkerFailure | null;
  registryFailureReason?: WorkshopRegistrySnapshotFailureReason | null;
  /** Public API names of required browser features this engine lacks. */
  missingCapabilities?: readonly string[];
}>;

/**
 * Privacy-safe client bootstrap diagnostic. Raw causes remain in the browser
 * realm for Console inspection; only stable Worker failure identity crosses
 * realm and protocol boundaries.
 */
export class WorkshopPreviewBootstrapError extends Error {
  readonly _tag = 'WorkshopPreviewBootstrapError' as const;
  readonly code: WorkshopPreviewBootstrapFailureCode;
  /** What the Registry or the browser lacked; absent when the stage alone says what failed. */
  declare readonly reason?: string;
  readonly retryable: boolean;
  readonly workerFailure: WorkshopPreviewWorkerFailure | null;
  readonly registryFailureReason: WorkshopRegistrySnapshotFailureReason | null;
  readonly missingCapabilities: readonly string[];
  readonly failureId: string | null;
  readonly reportedByServer: boolean;

  constructor(
    readonly stage: WorkshopPreviewBootstrapStage,
    options: WorkshopPreviewBootstrapErrorOptions = {},
  ) {
    super(
      'Workshop preview bootstrap could not be completed',
      Object.hasOwn(options, 'cause') ? { cause: options.cause } : undefined,
    );
    this.name = 'WorkshopPreviewBootstrapError';
    this.code = WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES[stage];
    // The engine will not gain features on retry; only an update or another browser helps.
    this.retryable = stage !== 'browser-capabilities';
    this.workerFailure = options.workerFailure ?? null;
    this.registryFailureReason = options.registryFailureReason ?? null;
    this.missingCapabilities = Object.freeze([...(options.missingCapabilities ?? [])]);
    // A diagnostic label admits no spaces or commas.
    const reason = this.registryFailureReason ?? this.missingCapabilities.join(':');
    if (reason !== '') this.reason = reason;
    this.failureId = options.failureId ?? options.workerFailure?.failureId ?? null;
    this.reportedByServer = options.reportedByServer ?? false;
  }
}

export class WorkshopPreviewActionSupersededError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_ACTION_SUPERSEDED' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop preview action was superseded', options);
    this.name = 'WorkshopPreviewActionSupersededError';
  }
}

export class WorkshopPreviewSessionTerminatedError extends Error {
  readonly _tag = 'WorkshopPreviewSessionTerminatedError' as const;
  readonly code = 'WORKSHOP_PREVIEW_SESSION_TERMINATED' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop preview session has ended', options);
    this.name = 'WorkshopPreviewSessionTerminatedError';
  }
}

export type WorkshopPrivateArtifactReadFailureReason =
  | 'authorization-required'
  | 'permission-denied'
  | 'release-unavailable'
  | 'rate-limited'
  | 'download-expired'
  | 'temporarily-unavailable'
  | 'verification-failed';
export type WorkshopPrivateArtifactReadStage =
  | 'transport'
  | 'capability'
  | 'artifact'
  | 'verification';

/** What was wrong with a response the download received; each has its own message. */
export type WorkshopPrivateArtifactResponseDetail =
  | 'http' | 'response-format' | 'byte-length' | 'digest' | 'release-mismatch' | 'response-decode';
/**
 * `network`: the request settled without any response (fetch's network
 * error), unlike an HTTP failure or a body interrupted after its headers.
 * `cancelled`: the caller aborted this download; it claims no request outcome.
 */
type WorkshopPrivateArtifactRequestDetail = 'network' | 'cancelled';

export function isWorkshopPrivateArtifactResponseDetail(
  detail: WorkshopPrivateArtifactReadError['detail'],
): detail is WorkshopPrivateArtifactResponseDetail {
  return detail !== undefined && detail !== 'network' && detail !== 'cancelled';
}

type WorkshopPrivateArtifactReadErrorOptions = ErrorOptions & Readonly<{
  status?: number | null;
  failureId?: string | null;
  retryAfterMilliseconds?: number | null;
  detail?: WorkshopPrivateArtifactResponseDetail | WorkshopPrivateArtifactRequestDetail;
  diagnostic?: Readonly<{
    readStage?: 'capability' | 'artifact';
    packageId?: string;
    version?: string;
    releaseDocumentBytes?: number;
    artifactBytes?: number;
    expectedBytes?: number;
    maximumBytes?: number;
    declaredBytes?: number;
    receivedBytes?: number;
    deadlineMs?: number;
  }>;
}>;

export class WorkshopPrivateArtifactReadError extends Error {
  readonly _tag = 'WorkshopPrivateArtifactReadError' as const;
  readonly status: number | null;
  readonly reportedByServer: boolean;
  failureId: string | null;
  readonly retryAfterMilliseconds: number | null;
  readonly detail: WorkshopPrivateArtifactReadErrorOptions['detail'];
  diagnostic: WorkshopPrivateArtifactReadErrorOptions['diagnostic'];
  /** The step and the check that failed, such as `WORKSHOP_PRIVATE_ARTIFACT_CAPABILITY_BYTE_LENGTH`. */
  readonly code: `WORKSHOP_PRIVATE_ARTIFACT_${string}`;

  constructor(
    readonly reason: WorkshopPrivateArtifactReadFailureReason =
      'verification-failed',
    readonly stage: WorkshopPrivateArtifactReadStage =
      reason === 'verification-failed' ? 'verification' : 'transport',
    options: WorkshopPrivateArtifactReadErrorOptions = {},
  ) {
    super(`Workshop artifact could not be read: ${stage}`, options);
    this.status = options.status ?? null;
    this.reportedByServer = options.detail === 'http' && options.failureId != null;
    this.failureId = options.failureId ?? null;
    this.retryAfterMilliseconds = options.retryAfterMilliseconds ?? null;
    this.detail = options.detail;
    this.code = `WORKSHOP_PRIVATE_ARTIFACT_${stage.toUpperCase()}_${
      (options.detail ?? reason).toUpperCase().replaceAll('-', '_')}`;
    this.diagnostic = options.diagnostic;
    this.name = 'WorkshopPrivateArtifactReadError';
  }
}

/** What a failed download reports, wherever it is reported: the facts it states and the response status. */
export function projectWorkshopPrivateArtifactFailure(error: WorkshopPrivateArtifactReadError): SanitizedWorkshopError {
  return {
    ...projectWorkshopError(error),
    phase: error.stage,
    ...(error.detail === undefined ? {} : { classification: error.detail }),
    ...(error.status !== null && error.status >= 100 && error.status <= 599
      ? { providerStatus: error.status } : {}),
  };
}

export function isReportableWorkshopPrivateArtifactFailure(error: WorkshopPrivateArtifactReadError): boolean {
  return error.reason === 'temporarily-unavailable' || error.reason === 'verification-failed';
}

/**
 * What the page knows of the host side of a failed action. Both are absent
 * when no action was created or no host was connected, never guessed.
 */
type WorkshopTavernHostIdentity = Readonly<{
  /** The action the page sent, which the Tavern runtime's reports share. */
  actionId?: string | undefined;
  /** The Scripts release the connected Tavern runtime announced. */
  hostRelease?: string | undefined;
}>;

/** Own fields, only when known, so the reported event's error context carries them too. */
function assignHostIdentity(error: object, { actionId, hostRelease }: WorkshopTavernHostIdentity): void {
  Object.assign(error, {
    ...(actionId === undefined ? {} : { actionId }),
    ...(hostRelease === undefined ? {} : { hostRelease }),
  });
}

export class WorkshopTavernBridgeActionError extends Error {
  readonly _tag = 'WorkshopTavernBridgeActionError' as const;
  readonly code = 'WORKSHOP_TAVERN_BRIDGE_ACTION_FAILED' as const;

  constructor(
    readonly controllerCode:
      | Extract<
        WorkshopTavernHostMessage,
        { type: 'failure' }
      >['code']
      | 'apply-outcome-unknown',
    readonly partial: boolean,
    readonly diagnostic?: WorkshopTavernFailureDiagnostic,
    readonly actionId?: string,
    /**
     * The Tavern runtime's host failure evidence. Null when it is
     * unavailable: a v1-v7 host, or no terminal arrived from the host.
     */
    readonly evidence: WorkshopTavernFailureEvidence | null = null,
    options?: ErrorOptions & Pick<WorkshopTavernHostIdentity, 'hostRelease'>,
  ) {
    super('Workshop Tavern controller action failed', options);
    this.name = 'WorkshopTavernBridgeActionError';
    assignHostIdentity(this, { hostRelease: options?.hostRelease });
  }

  declare readonly hostRelease?: string;
}

/**
 * The host's persistence completion, when a v8 host sent one that agrees
 * with the failure's own `partial` flag and, for `confirmed`, with final
 * verification having been reached; null when unavailable.
 */
export function workshopTavernApplyCompletion(
  error: WorkshopTavernBridgeActionError,
): Extract<NonNullable<WorkshopTavernFailureEvidence['persistence']>, { status: 'recorded' }> | null {
  const persistence = error.evidence?.persistence;
  if (persistence?.status !== 'recorded') return null;
  const wrote = persistence.completion !== 'not-submitted';
  if (wrote !== error.partial) return null;
  // Writes stop before verification only partway through the write set.
  if (persistence.completion === 'confirmed' && error.evidence?.verification?.status === 'not-reached') return null;
  return persistence;
}

/**
 * Every write was confirmed, and the final readback decoded but differs from
 * the installation target: Tavern holds a known change that is not the
 * target. Only a confirmed write set reaches final verification, and only a
 * decoded comparison reports `readback-mismatch`.
 */
export function isWorkshopTavernFinalReadbackDrift(
  error: WorkshopTavernBridgeActionError,
): boolean {
  return error.controllerCode === 'partial-apply'
    && error.diagnostic?.stage === 'apply-final-verification'
    && error.diagnostic.reason === 'readback-mismatch';
}

export type WorkshopTavernBridgeOperation =
  | 'capture'
  | 'prepare'
  | 'apply'
  | 'cancel'
  | 'inspect'
  | 'prepare-maintenance'
  | 'prepare-reset'
  | 'prepare-global-reset'
  | 'apply-maintenance';

/** The operations a host accepts only once it announced installation maintenance. */
export type WorkshopTavernMaintenanceOperation = Exclude<
  WorkshopTavernBridgeOperation,
  'capture' | 'prepare' | 'apply' | 'cancel'
>;

/** The operations that may write to Tavern once the controller admits them. */
export function isWorkshopTavernMutationOperation(
  operation: WorkshopTavernBridgeOperation | null,
): operation is 'apply' | 'apply-maintenance' {
  return operation === 'apply' || operation === 'apply-maintenance';
}

/**
 * `unavailable`: no host is connected. `module-load-failed`: this page could
 * not load its own bridge, so it never looked for a host. `unsupported`: the
 * connected host never announced the capability the operation needs, so the
 * frame did not send it.
 */
export type WorkshopTavernBridgeTransportFailure =
  | 'unavailable'
  | 'module-load-failed'
  | 'timeout'
  | 'not-delivered'
  | 'unsupported';

/** Local diagnostics only; never added to the independently released bridge wire format. */
export type WorkshopTavernTransportDiagnostic = Readonly<{
  stage: 'bridge-connection' | 'bridge-delivery' | 'bridge-response'
    | 'session-activation' | 'plan-generation' | 'authorization'
    | 'artifact-download' | 'controller-prepare';
  durationMs: number;
  budgetMs?: number;
  /** Time through postMessage returning. This does not acknowledge delivery. */
  dispatchMs?: number;
}>;

/**
 * A failure owned by the local iframe transport, before a controller terminal
 * message exists. Keeping this distinct from controller action failures lets
 * callers present transport recovery without misclassifying it as a check or
 * apply-engine failure.
 */
export class WorkshopTavernBridgeTransportError extends Error {
  readonly _tag = 'WorkshopTavernBridgeTransportError' as const;
  readonly code = 'WORKSHOP_TAVERN_BRIDGE_TRANSPORT_FAILED' as const;

  constructor(
    readonly operation: WorkshopTavernBridgeOperation,
    readonly reason: WorkshopTavernBridgeTransportFailure,
    cause?: unknown,
    readonly diagnostic?: WorkshopTavernTransportDiagnostic,
    host: WorkshopTavernHostIdentity = {},
  ) {
    super(
      'Workshop Tavern transport failed',
      cause === undefined ? undefined : { cause },
    );
    this.name = 'WorkshopTavernBridgeTransportError';
    assignHostIdentity(this, host);
  }

  declare readonly actionId?: string;
  declare readonly hostRelease?: string;
}

export class WorkshopTavernSessionTerminatedError extends Error {
  readonly _tag = 'WorkshopTavernSessionTerminatedError' as const;
  readonly code = 'WORKSHOP_TAVERN_SESSION_TERMINATED' as const;
  /** The action still awaiting its result when the session ended, if any. */
  readonly interruptedOperation: WorkshopTavernBridgeOperation | null;

  constructor(options?: ErrorOptions & WorkshopTavernHostIdentity & Readonly<{
    interruptedOperation?: WorkshopTavernBridgeOperation;
  }>) {
    super('Workshop Tavern session has ended', options);
    this.name = 'WorkshopTavernSessionTerminatedError';
    this.interruptedOperation = options?.interruptedOperation ?? null;
    assignHostIdentity(this, options ?? {});
  }

  declare readonly actionId?: string;
  declare readonly hostRelease?: string;
}

/** Local operation context; the original error keeps its identity and cause. */
export class WorkshopPreviewImportError extends Error {
  constructor(readonly stage: WorkshopPreviewImportStage, cause: unknown) {
    super('Workshop snapshot import could not be completed', { cause });
    this.name = 'WorkshopPreviewImportError';
  }
}

/** Local caller facts; no raw input or inferred solver search progress. */
export type WorkshopPreviewActionWorkload = Readonly<{
  requestKind: string;
  inputBytes?: number;
  documentCount?: number;
  /** The latest received projection, which may precede the failed action. */
  projectionAtFailure?: Readonly<{
    kind: string;
    graphNodeCount: number;
    graphEdgeCount: number;
    packageCount: number;
    closure?: RegistryPreviewClosureBudgetUsageV1;
  }>;
}>;

/** States the Worker's own diagnosis of the failed action, not that an action failed. */
export class WorkshopPreviewWorkerActionError extends Error {
  readonly _tag = 'WorkshopPreviewWorkerActionError' as const;
  failureId: string | null;
  readonly code: string;
  declare readonly reason?: string;
  declare readonly stage?: string;

  constructor(
    readonly failure: WorkshopPreviewWorkerFailure,
    options?: ErrorOptions,
    readonly workload?: WorkshopPreviewActionWorkload,
  ) {
    super('Workshop preview check could not be completed', options);
    this.name = 'WorkshopPreviewWorkerActionError';
    this.failureId = failure.failureId ?? null;
    this.code = failure.diagnostic?.code
      ?? (failure.category === 'input' ? failure.reason : undefined)
      ?? failure.code;
    const reason = failure.crypto?.reason ?? (failure.category === 'action' ? failure.reason : undefined);
    const stage = failure.diagnostic?.stage
      ?? (failure.category === 'input' ? failure.resourceViolation?.stage : undefined)
      ?? failure.stage;
    if (reason !== undefined) this.reason = reason;
    if (stage !== null) this.stage = stage;
  }
}

/** A check the Worker's code could not finish; its preview state stays usable. */
export class WorkshopPreviewIncompleteCheckError extends Error {
  readonly _tag = 'WorkshopPreviewIncompleteCheckError' as const;
  readonly code = 'WORKSHOP_PREVIEW_CHECK_INCOMPLETE' as const;

  constructor(readonly reason: WorkshopPreviewIncompleteCheck['reason'], options?: ErrorOptions) {
    super('Workshop preview check stayed incomplete', options);
    this.name = 'WorkshopPreviewIncompleteCheckError';
  }
}

/** A Tavern step the page refused before sending it: the preview it was offered for is gone. */
export class WorkshopTavernActionOutdatedError extends Error {
  readonly _tag = 'WorkshopTavernActionOutdatedError' as const;
  readonly code = 'WORKSHOP_TAVERN_ACTION_OUTDATED' as const;

  constructor(readonly reason: 'snapshot-missing' | 'preview-changed', options?: ErrorOptions) {
    super(`Workshop Tavern action no longer matches the preview: ${reason}`, options);
    this.name = 'WorkshopTavernActionOutdatedError';
  }
}

export class WorkshopPreviewWorkerProtocolError extends Error {
  readonly _tag = 'WorkshopPreviewWorkerProtocolError' as const;
  readonly stage = 'worker-communication' as const;
  readonly code = 'WORKSHOP_PREVIEW_WORKER_PROTOCOL_INVALID' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop preview Worker returned an invalid message', options);
    this.name = 'WorkshopPreviewWorkerProtocolError';
  }
}

export type WorkshopPreviewWorkerRuntimeStage =
  | 'worker-load'
  | 'worker-runtime'
  | 'worker-communication';

export class WorkshopPreviewWorkerRuntimeError extends Error {
  readonly _tag = 'WorkshopPreviewWorkerRuntimeError' as const;
  readonly code = 'WORKSHOP_PREVIEW_WORKER_RUNTIME_FAILED' as const;
  readonly retryable = true;

  constructor(
    readonly stage: WorkshopPreviewWorkerRuntimeStage,
    options?: ErrorOptions,
    readonly workload?: WorkshopPreviewActionWorkload,
  ) {
    super('Workshop preview Worker runtime failed', options);
    this.name = 'WorkshopPreviewWorkerRuntimeError';
  }
}

type WorkshopTavernApplyWorkerError = Extract<
  WorkshopTavernApplyWorkerResponse,
  { type: 'error' }
>;

/** A failure the bridge itself raised, before or after the host answered. */
type WorkshopTavernBridgeError =
  | WorkshopTavernBridgeActionError
  | WorkshopTavernBridgeTransportError
  | WorkshopTavernSessionTerminatedError;

export function isWorkshopTavernBridgeError(error: unknown): error is WorkshopTavernBridgeError {
  return error instanceof WorkshopTavernBridgeActionError
    || error instanceof WorkshopTavernBridgeTransportError
    || error instanceof WorkshopTavernSessionTerminatedError;
}

/**
 * The Worker's apply-plan rejection in the page realm. `subject` and
 * `evidence` are own fields, so Local Preview UI, copied diagnostics and the
 * Sentry event (ExtraErrorData) read the same facts the Worker decided on.
 */
export class WorkshopTavernApplyPlanError extends Error {
  readonly code = 'WORKSHOP_TAVERN_APPLY_PLAN_FAILED' as const;
  /** Null when the rejection named no package. */
  readonly subject: NonNullable<WorkshopTavernApplyWorkerError['subject']> | null;
  /** Null when the check recorded no comparison operands. */
  readonly evidence: NonNullable<WorkshopTavernApplyWorkerError['evidence']> | null;
  /** Evidence the Worker held but omitted because it failed its schema. */
  readonly evidenceOmission: NonNullable<WorkshopTavernApplyWorkerError['evidenceOmission']> | null;
  /** The Worker's own record of an unexpected failure; null for an expected rejection. */
  readonly failureId: string | null;
  /** The rejection's reason, else the code that says why no plan was drafted. */
  readonly reason: string;

  constructor(
    readonly workerCode: WorkshopTavernApplyWorkerError['code'],
    readonly workerReason?: Exclude<WorkshopTavernApplyWorkerError['reason'], undefined>,
    options?: ErrorOptions & Readonly<{
      failureId?: string;
      subject?: WorkshopTavernApplyWorkerError['subject'];
      evidence?: WorkshopTavernApplyWorkerError['evidence'];
      evidenceOmission?: WorkshopTavernApplyWorkerError['evidenceOmission'];
    }>,
  ) {
    super('Workshop Tavern apply plan could not be created', options);
    this.name = 'WorkshopTavernApplyPlanError';
    this.reason = workerReason ?? workerCode;
    this.failureId = options?.failureId ?? null;
    this.subject = options?.subject ?? null;
    this.evidence = options?.evidence ?? null;
    this.evidenceOmission = options?.evidenceOmission ?? null;
  }
}

export class WorkshopLocalPreviewDetailError extends Error {
  readonly _tag = 'WorkshopLocalPreviewDetailError' as const;
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_FAILED' as const;
  readonly reason: WorkshopLocalPreviewDetailErrorCode;
  /** The diagnostic ID of this failure's records, when it was reported. */
  failureId: string | null;

  constructor(
    readonly workerCode: WorkshopLocalPreviewDetailErrorCode,
    options?: ErrorOptions & Readonly<{ failureId?: string }>,
  ) {
    super('Workshop local preview detail could not be loaded', options);
    this.name = 'WorkshopLocalPreviewDetailError';
    this.reason = workerCode;
    this.failureId = options?.failureId ?? null;
  }
}

export class WorkshopLocalPreviewDetailCancelledError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_CANCELLED' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop local preview detail request was cancelled', options);
    this.name = 'WorkshopLocalPreviewDetailCancelledError';
  }
}
