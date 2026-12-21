'use client';

import type {
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernFailureEvidence,
  WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';

import type { WorkshopPreviewImportStage } from '@daoyuan/previewer/domain/errors';

import type { WorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/protocol';
import type {
  WorkshopLocalPreviewDetailErrorCode,
} from '@daoyuan/previewer/worker/detail-protocol';
import type {
  WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';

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

const WORKSHOP_PREVIEW_BOOTSTRAP_RETRYABILITY = Object.freeze({
  // The engine will not gain features on retry; only an update or another browser helps.
  'browser-capabilities': false,
  'session-module-load': true,
  'session-create': true,
  'worker-construction': true,
  'worker-load': true,
  'worker-runtime': true,
  'worker-communication': true,
  'registry-load': true,
  'worker-bootstrap': true,
} satisfies Record<WorkshopPreviewBootstrapStage, boolean>);

/**
 * Privacy-safe client bootstrap diagnostic. Raw causes remain in the browser
 * realm for Console inspection; only stable Worker failure identity crosses
 * realm and protocol boundaries.
 */
export class WorkshopPreviewBootstrapError extends Error {
  readonly code: WorkshopPreviewBootstrapFailureCode;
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
    this.retryable = WORKSHOP_PREVIEW_BOOTSTRAP_RETRYABILITY[stage];
    this.workerFailure = options.workerFailure ?? null;
    this.registryFailureReason = options.registryFailureReason ?? null;
    this.missingCapabilities = Object.freeze([...(options.missingCapabilities ?? [])]);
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
  readonly status: number | null;
  readonly reportedByServer: boolean;
  failureId: string | null;
  readonly retryAfterMilliseconds: number | null;
  readonly detail: WorkshopPrivateArtifactReadErrorOptions['detail'];
  diagnostic: WorkshopPrivateArtifactReadErrorOptions['diagnostic'];
  readonly code = 'WORKSHOP_PRIVATE_ARTIFACT_READ_FAILED' as const;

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
    this.diagnostic = options.diagnostic;
    this.name = 'WorkshopPrivateArtifactReadError';
  }
}

export function isReportableWorkshopPrivateArtifactFailure(error: WorkshopPrivateArtifactReadError): boolean {
  return error.reason === 'temporarily-unavailable' || error.reason === 'verification-failed';
}

export class WorkshopTavernBridgeActionError extends Error {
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
    options?: ErrorOptions & Readonly<{
      /** The Scripts release of the Tavern runtime this failure came from. */
      hostRelease?: string;
    }>,
  ) {
    super('Workshop Tavern controller action failed', options);
    this.name = 'WorkshopTavernBridgeActionError';
    // An own field, so the reported event's error context carries it too.
    if (options?.hostRelease !== undefined) this.hostRelease = options.hostRelease;
  }

  /** The Scripts release the connected Tavern runtime announced; absent when it is unknown. */
  declare readonly hostRelease?: string;
}

/**
 * Whether the host refused after the write was submitted: while it drained
 * the settings requests of a binding save it had already read back
 * (`settings-receipt`). The host records the write as not applied, but it
 * may have taken effect, so it is never presented as unwritten.
 */
export function isWorkshopTavernRefusalAfterSubmission(error: WorkshopTavernBridgeActionError): boolean {
  const conflict = error.evidence?.conflict;
  return conflict?.status === 'recorded' && conflict.checkpoint === 'settings-receipt';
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

/** The operations that may write to Tavern once the controller admits them. */
export function isWorkshopTavernMutationOperation(
  operation: WorkshopTavernBridgeOperation | null,
): operation is 'apply' | 'apply-maintenance' {
  return operation === 'apply' || operation === 'apply-maintenance';
}

/**
 * `unsupported`: the connected host never announced the capability the
 * operation needs, so the frame did not send it.
 */
export type WorkshopTavernBridgeTransportFailure =
  | 'unavailable'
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
}>;

/**
 * A failure owned by the local iframe transport, before a controller terminal
 * message exists. Keeping this distinct from controller action failures lets
 * callers present transport recovery without misclassifying it as a check or
 * apply-engine failure.
 */
export class WorkshopTavernBridgeTransportError extends Error {
  readonly code = 'WORKSHOP_TAVERN_BRIDGE_TRANSPORT_FAILED' as const;

  constructor(
    readonly operation: WorkshopTavernBridgeOperation,
    readonly reason: WorkshopTavernBridgeTransportFailure,
    cause?: unknown,
    readonly diagnostic?: WorkshopTavernTransportDiagnostic,
  ) {
    super(
      'Workshop Tavern transport failed',
      cause === undefined ? undefined : { cause },
    );
    this.name = 'WorkshopTavernBridgeTransportError';
  }
}

export class WorkshopTavernSessionTerminatedError extends Error {
  readonly code = 'WORKSHOP_TAVERN_SESSION_TERMINATED' as const;
  /** The action still awaiting its result when the session ended, if any. */
  readonly interruptedOperation: WorkshopTavernBridgeOperation | null;

  constructor(options?: ErrorOptions & Readonly<{
    interruptedOperation?: WorkshopTavernBridgeOperation;
  }>) {
    super('Workshop Tavern session has ended', options);
    this.name = 'WorkshopTavernSessionTerminatedError';
    this.interruptedOperation = options?.interruptedOperation ?? null;
  }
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
    closure?: Readonly<{ releases: number; entries: number; releaseDocumentBytes: number }>;
  }>;
}>;

export class WorkshopPreviewWorkerActionError extends Error {
  failureId: string | null;
  readonly code = 'WORKSHOP_PREVIEW_WORKER_ACTION_FAILED' as const;

  constructor(
    readonly failure: WorkshopPreviewWorkerFailure,
    options?: ErrorOptions,
    readonly workload?: WorkshopPreviewActionWorkload,
  ) {
    super('Workshop preview check could not be completed', options);
    this.name = 'WorkshopPreviewWorkerActionError';
    this.failureId = failure.failureId ?? null;
  }
}

export class WorkshopPreviewWorkerProtocolError extends Error {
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
    this.failureId = options?.failureId ?? null;
    this.subject = options?.subject ?? null;
    this.evidence = options?.evidence ?? null;
    this.evidenceOmission = options?.evidenceOmission ?? null;
  }
}

export class WorkshopLocalPreviewDetailError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_FAILED' as const;
  /** The diagnostic ID of this failure's records, when it was reported. */
  failureId: string | null;

  constructor(
    readonly workerCode: WorkshopLocalPreviewDetailErrorCode,
    options?: ErrorOptions & Readonly<{ failureId?: string }>,
  ) {
    super('Workshop local preview detail could not be loaded', options);
    this.name = 'WorkshopLocalPreviewDetailError';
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
