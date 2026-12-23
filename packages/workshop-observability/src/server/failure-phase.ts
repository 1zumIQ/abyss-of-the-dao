import 'server-only';

import { ZodError } from 'zod';

import { ownValue, readInterruption } from '@daoyuan/monitoring/failure-facts';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import type {
  SanitizedWorkshopError,
  WorkshopFailureContext,
} from '@daoyuan/workshop-observability/failure/contract';
import {
  readFailureErrorChain,
  readFailurePhase,
  readFailureStage,
  readRuntimeFailureFlags,
  type FailurePhase,
} from '@daoyuan/monitoring/failure-phase';

type WorkshopFailureClassification =
  | 'unknown'
  | 'database_connection'
  | 'network_connection'
  | 'network_timeout'
  | 'database_constraint'
  | 'database_serialization'
  | 'database_deadlock'
  | 'database_configuration'
  | 'database_schema'
  | 'database_query'
  | 'database_query_cancelled'
  | 'database_lock_unavailable'
  | 'database_capacity'
  | 'configuration'
  | 'schema_validation'
  | 'integrity'
  | 'provider_response'
  | 'provider_capacity'
  | 'provider_transient'
  | 'cancelled'
  | 'response_size';

type SafeFailureClassification = Readonly<{
  classification: WorkshopFailureClassification;
  code?: string;
  retryable?: boolean;
}>;

type WorkshopFailurePhaseMetadata = SafeFailureClassification & Partial<FailurePhase>;

/** A connect attempt names itself; a more specific cause, such as a refused login, still decides. */
const DATABASE_CONNECT_FAILED = 'WORKSHOP_DATABASE_CONNECT_FAILED';

// Only fixed driver/configuration discriminators are eligible for projection.
// Messages, names, SQL, constraints and provider-specific details are never read.
const CODE_CLASSIFICATIONS: Readonly<Record<string, WorkshopFailureClassification>> = {
  '08000': 'database_connection',
  '08001': 'database_connection',
  '08003': 'database_connection',
  '08004': 'database_connection',
  '08006': 'database_connection',
  '08007': 'database_connection',
  '08P01': 'database_connection',
  ECONNREFUSED: 'network_connection',
  ECONNRESET: 'network_connection',
  EPIPE: 'network_connection',
  ENOTFOUND: 'network_connection',
  EAI_AGAIN: 'network_connection',
  ENETUNREACH: 'network_connection',
  EHOSTUNREACH: 'network_connection',
  ETIMEDOUT: 'network_timeout',
  ESOCKETTIMEDOUT: 'network_timeout',
  '23502': 'database_constraint',
  '23503': 'database_constraint',
  '23505': 'database_constraint',
  '23514': 'database_constraint',
  '23P01': 'database_constraint',
  '40001': 'database_serialization',
  '40P01': 'database_deadlock',
  '28000': 'database_configuration',
  '28P01': 'database_configuration',
  '3D000': 'database_configuration',
  '3F000': 'database_configuration',
  [DATABASE_CONNECT_FAILED]: 'database_connection',
  WORKSHOP_DATABASE_CONFIGURATION_INVALID: 'database_configuration',
  '42P01': 'database_schema',
  '42703': 'database_schema',
  '42601': 'database_query',
  '42883': 'database_query',
  '57014': 'database_query_cancelled',
  '55P03': 'database_lock_unavailable',
  '53200': 'database_capacity',
  '53300': 'database_capacity',
  AUTH_SESSION_CONFIGURATION_INVALID: 'configuration',
  WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID: 'configuration',
  WORKSHOP_IDENTITY_KEY_INDEPENDENCE_VIOLATION: 'configuration',
  WORKSHOP_BROWSER_JSON_RESPONSE_TOO_LARGE: 'response_size',
  WORKSHOP_MATERIALIZED_REGISTRY_RUNTIME_CONFIGURATION_INVALID: 'configuration',
  WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID: 'configuration',
  WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID: 'configuration',
  WORKSHOP_BLOB_PROTOCOL_INVALID: 'provider_response',
  WORKSHOP_BLOB_OPERATION_TIMEOUT: 'network_timeout',
  WORKSHOP_BLOB_BODY_TIMEOUT: 'network_timeout',
  WORKSHOP_BLOB_READ_LIMIT_EXCEEDED: 'integrity',
  WORKSHOP_BLOB_READ_SIZE_MISMATCH: 'integrity',
  WORKSHOP_REGISTRY_OBJECT_TIMEOUT: 'network_timeout',
  WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE: 'provider_response',
  WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE: 'provider_response',
  WORKSHOP_REGISTRY_OBJECT_INVALID: 'integrity',
  REGISTRY_SNAPSHOT_SIGNATURE_INVALID: 'integrity',
  REGISTRY_SNAPSHOT_NOT_YET_VALID: 'integrity',
  REGISTRY_CANONICAL_WIRE_BYTES_INVALID: 'integrity',
  REGISTRY_WIRE_SCHEMA_VERSION_UNSUPPORTED: 'schema_validation',
  WORKSHOP_ARTIFACT_REDIS_TIMEOUT: 'network_timeout',
  WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID: 'schema_validation',
  WORKSHOP_ARTIFACT_REDIS_PROVIDER_FAILED: 'provider_response',
  WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED: 'provider_response',
  WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID: 'integrity',
};

function classifyFailure(chain: readonly object[]): SafeFailureClassification {
  let connectFailed = false;
  for (const error of chain) {
    const code: unknown = ownValue(error, 'code');
    if (code === DATABASE_CONNECT_FAILED) {
      connectFailed = true;
      continue;
    }
    if (typeof code === 'string' && Object.hasOwn(CODE_CLASSIFICATIONS, code)) {
      return Object.freeze({ classification: CODE_CLASSIFICATIONS[code], code });
    }
    try {
      if (error instanceof ZodError) {
        return Object.freeze({ classification: 'schema_validation' });
      }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A hostile getter or proxy makes instanceof throw for this cause; it is skipped and the rest of the chain still classifies the failure (unknown when nothing matches), while reporting the proxy would recurse into this classifier.
    } catch {}
  }
  // Socket closes and driver timeouts during a connect carry no code of their own.
  if (connectFailed) {
    return Object.freeze({ classification: 'database_connection', code: DATABASE_CONNECT_FAILED, retryable: true });
  }
  // Documented runtime flags classify failures that carry no allowlisted code.
  const facts = readRuntimeFailureFlags(chain);
  const retryable = facts.retryable === undefined ? {} : { retryable: facts.retryable };
  if (facts.errorType === 'AbortError') return Object.freeze({ classification: 'cancelled' });
  // A deadline stays a timeout when its error wraps what the ended work raised.
  if (chain.some((error) => readInterruption(error) === 'timeout')) return Object.freeze({ classification: 'network_timeout' });
  if (facts.overloaded === true) return Object.freeze({ classification: 'provider_capacity', ...retryable });
  if (facts.retryable === true) return Object.freeze({ classification: 'provider_transient', ...retryable });
  return Object.freeze({ classification: 'unknown', ...retryable });
}

/** Add Workshop's allowlisted classification to the shared phase diagnostics. */
export function readWorkshopFailurePhase(error: unknown): WorkshopFailurePhaseMetadata {
  try {
    return {
      ...classifyFailure(readFailureErrorChain(error)),
      ...readFailurePhase(error),
    };
  } catch {
    return { classification: 'unknown' };
  }
}

/**
 * The upstream outages and timeouts: a database, network or provider that
 * failed for now, where the same work can succeed later. A route declares
 * them as failures behind its 503, and a durable step retries them.
 */
const UPSTREAM_CLASSIFICATIONS: ReadonlySet<WorkshopFailureClassification> = new Set([
  'database_connection',
  'database_capacity',
  'database_lock_unavailable',
  'database_serialization',
  'database_deadlock',
  'network_connection',
  'network_timeout',
  'provider_capacity',
  'provider_transient',
  'provider_response',
]);

/** Whether a failure, or a cause in its chain, is an upstream outage or timeout. */
export function isUpstreamWorkshopFailure(error: unknown): boolean {
  return UPSTREAM_CLASSIFICATIONS.has(readWorkshopFailurePhase(error).classification);
}

/**
 * The stage migrated code names with its Effect spans when the owner recorded
 * no phase. It is the record's `stage` (`daoyuan.stage`) only: an owner's
 * recorded phase alone enters the error projection and the Sentry fingerprint,
 * so a span never regroups an existing issue.
 */
function withSpanStage(error: unknown, context: WorkshopFailureContext): WorkshopFailureContext {
  if (context.stage !== undefined || readFailurePhase(error) !== undefined) return context;
  const stage = readFailureStage(error);
  return stage === undefined ? context : { ...context, stage };
}

/** Owner projections retain their domain identity and more specific diagnostics. */
export function enrichWorkshopFailureContext(
  error: unknown,
  original: WorkshopFailureContext,
): WorkshopFailureContext {
  try {
    const context = withSpanStage(error, original);
    const metadata = readWorkshopFailurePhase(error);
    if (
      metadata.phase === undefined
      && metadata.classification === 'unknown'
      && metadata.retryable === undefined
    ) return context;
    // The final reporter validates the merged projection before serialization.
    const projection: SanitizedWorkshopError = context.errorProjection ?? projectWorkshopError(error);
    return {
      ...context,
      errorProjection: {
        ...metadata,
        ...projection,
        classification: projection.classification ?? metadata.classification,
        ...(projection.phase === undefined && metadata.phase !== undefined
          ? { phase: metadata.phase } : {}),
        ...(projection.durationMs === undefined && metadata.durationMs !== undefined
          ? { durationMs: metadata.durationMs } : {}),
        ...(projection.code === undefined && metadata.code !== undefined
          ? { code: metadata.code } : {}),
        ...(projection.retryable === undefined && metadata.retryable !== undefined
          ? { retryable: metadata.retryable } : {}),
      },
    };
  } catch {
    // An error that cannot be inspected adds no diagnostics; it is reported with the owner's own context.
    return original;
  }
}
