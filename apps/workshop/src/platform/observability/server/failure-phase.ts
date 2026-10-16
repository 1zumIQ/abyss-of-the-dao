import 'server-only';

import { ZodError } from 'zod';

import type {
  SanitizedWorkshopError,
  WorkshopFailureContext,
} from '@/platform/observability';

export type WorkshopFailurePhase =
  | 'runtime_initialization'
  | 'request_decode'
  | 'response_projection'
  | 'database_connect'
  | 'database_close'
  | 'identity_session'
  | 'identity_configuration'
  | 'profile_prepare'
  | 'profile_callback'
  | 'profile_mutation'
  | 'transaction_commit'
  | 'metadata_handoff'
  | 'mutation_boundary'
  | 'draft_read'
  | 'draft_projection'
  | 'draft_persistence'
  | 'validation_admission'
  | 'validation_claim'
  | 'validation_finalize'
  | 'catalog_snapshot'
  | 'registry_read'
  | 'registry_current_read'
  | 'registry_descriptor_verify'
  | 'registry_index_read'
  | 'registry_index_verify'
  | 'download_counts_snapshot'
  | 'download_counts_projection'
  | 'validation_snapshot'
  | 'submission_prepare'
  | 'submission_candidate'
  | 'submission_promote'
  | 'workflow_dispatch'
  | 'submission_cleanup';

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
  | 'response_size';

type SafeFailureClassification = Readonly<{
  classification: WorkshopFailureClassification;
  code?: string;
}>;

type WorkshopFailurePhaseMetadata = SafeFailureClassification & Readonly<{
  phase?: WorkshopFailurePhase;
  durationMs?: number;
}>;

const MAX_CAUSE_DEPTH = 5;
const phaseMetadataSymbol = Symbol.for('daoyuan.workshop.failure-phase');
type PhaseMetadataGlobal = typeof globalThis & {
  [phaseMetadataSymbol]?: WeakMap<object, WorkshopFailurePhaseMetadata>;
};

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

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function readOwnDataProperty(value: object, key: 'code' | 'cause'): unknown {
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && 'value' in descriptor
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function errorChain(error: unknown): readonly object[] {
  const chain: object[] = [];
  let current = error;
  while (isObject(current) && chain.length < MAX_CAUSE_DEPTH && !chain.includes(current)) {
    chain.push(current);
    current = readOwnDataProperty(current, 'cause');
  }
  return chain;
}

function classifyFailure(chain: readonly object[]): SafeFailureClassification {
  for (const error of chain) {
    const code = readOwnDataProperty(error, 'code');
    if (typeof code === 'string' && Object.hasOwn(CODE_CLASSIFICATIONS, code)) {
      return Object.freeze({ classification: CODE_CLASSIFICATIONS[code], code });
    }
    try {
      if (error instanceof ZodError) {
        return Object.freeze({ classification: 'schema_validation' });
      }
    } catch {
      // A hostile getter/proxy must not affect the application exception.
    }
  }
  return Object.freeze({ classification: 'unknown' });
}

function phaseMetadata(): WeakMap<object, WorkshopFailurePhaseMetadata> {
  const scope = globalThis as PhaseMetadataGlobal;
  return scope[phaseMetadataSymbol] ??= new WeakMap<object, WorkshopFailurePhaseMetadata>();
}

/** Reads only bounded, allowlisted metadata; it never serializes the exception. */
export function readWorkshopFailurePhase(error: unknown): WorkshopFailurePhaseMetadata {
  try {
    const chain = errorChain(error);
    const phases = phaseMetadata();
    for (const entry of chain) {
      const annotated = phases.get(entry);
      if (annotated !== undefined) return annotated;
    }
    return classifyFailure(chain);
  } catch {
    return Object.freeze({ classification: 'unknown' });
  }
}

function now(): number {
  try {
    const value = performance.now();
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

export function recordWorkshopFailurePhase(
  error: unknown,
  phase: WorkshopFailurePhase,
  durationMs: number,
): void {
  try {
    if (!isObject(error)) return;
    // The first annotation follows the same exception through outer boundaries.
    // It preserves the deepest phase, including when an owner wraps it in cause.
    const current = readWorkshopFailurePhase(error);
    if (current.phase !== undefined) return;
    phaseMetadata().set(error, Object.freeze({
      ...current,
      phase,
      durationMs: Math.min(
        Number.MAX_SAFE_INTEGER,
        Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0,
      ),
    }));
  } catch {
    // Phase diagnostics are best-effort and never replace a thrown value.
  }
}

/** Carries diagnostics across an owner's existing rollback/domain-error mapping. */
export function transferWorkshopFailurePhase(source: unknown, target: unknown): void {
  try {
    if (!isObject(target) || readWorkshopFailurePhase(target).phase !== undefined) return;
    const metadata = readWorkshopFailurePhase(source);
    if (metadata.phase !== undefined) phaseMetadata().set(target, metadata);
  } catch {
    // Existing error mapping and rollback semantics must remain unchanged.
  }
}

export async function runWorkshopFailurePhase<Result>(
  phase: WorkshopFailurePhase,
  operation: () => Result | Promise<Result>,
): Promise<Result> {
  const startedAt = now();
  try {
    return await operation();
  } catch (error) {
    recordWorkshopFailurePhase(error, phase, now() - startedAt);
    throw error;
  }
}

export function runWorkshopFailurePhaseSync<Result>(
  phase: WorkshopFailurePhase,
  operation: () => Result,
): Result {
  const startedAt = now();
  try {
    return operation();
  } catch (error) {
    recordWorkshopFailurePhase(error, phase, now() - startedAt);
    throw error;
  }
}

/** Owner projections retain their domain identity and more specific diagnostics. */
export function enrichWorkshopFailureContext(
  error: unknown,
  context: WorkshopFailureContext,
): WorkshopFailureContext {
  try {
    const metadata = readWorkshopFailurePhase(error);
    if (metadata.phase === undefined && metadata.classification === 'unknown') return context;
    // The final reporter validates the merged projection before serialization.
    const projection: SanitizedWorkshopError = context.errorProjection === undefined
      ? { kind: 'UnknownFailure' }
      : context.errorProjection;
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
      },
    };
  } catch {
    return context;
  }
}
