import { FAILURE_LABEL, FAILURE_OUTCOMES } from '@daoyuan/monitoring/failure-facts';
import { renderDigestSchema } from '@daoyuan/monitoring/failure-reference';
import * as z from 'zod';

export const WORKSHOP_FAILURE_SCHEMA_VERSION = 1 as const;

/** The labels every reader of an error's facts passes on, so a label one accepts never fails the whole record. */
const operationalLabelSchema = z.string().regex(FAILURE_LABEL);

/** A query-free request path: the endpoint a browser request failed against. */
const endpointSchema = z.string()
  .min(1)
  .max(256)
  .regex(/^\/[A-Za-z0-9_.:@%~/-]*$/u);

const workshopFailureRuntimeSchema = z.enum([
  'browser',
  'next-node',
  'cloudflare-worker',
]);

const workshopFailureEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
  'test',
  'unknown',
]);

const workshopFailureBoundarySchema = z.enum([
  'http',
  'next-request',
  'react',
  'readiness',
  'maintenance',
  'scheduled',
  'workflow',
]);

/** Route pattern of a framework request, such as `/workshop/[locale]/packages/[packageId]`. */
const routeSchema = z.string()
  .min(1)
  .max(256)
  .regex(/^\/[A-Za-z0-9_.:@~/()[\]-]*$/u);

/** Absent when the owner does not know the state effect, or the operation writes nothing. */
const workshopFailureOutcomeSchema = z.enum(FAILURE_OUTCOMES);

/** The shared component that failed below the operation, as `readFailureFault` reads it. */
const failureFaultSchema = z.strictObject({
  component: operationalLabelSchema,
  reason: operationalLabelSchema,
  stage: operationalLabelSchema.optional(),
  httpStatus: z.number().int().min(100).max(599).optional(),
});

const workshopFailureSubsystemSchema = z.enum([
  'administration',
  'assets',
  'authoring',
  'identity',
  'monitoring',
  'moderation',
  'observability',
  'publication',
  'registry',
  'review',
  'script_review',
  'session',
  'validation',
]);

export const sanitizedErrorFields = z.strictObject({
  kind: operationalLabelSchema,
  code: operationalLabelSchema.optional(),
  reason: operationalLabelSchema.optional(),
  classification: operationalLabelSchema.optional(),
  phase: operationalLabelSchema.optional(),
  field: operationalLabelSchema.optional(),
  variableName: operationalLabelSchema.optional(),
  environment: operationalLabelSchema.optional(),
  trustDomain: operationalLabelSchema.optional(),
  /** Elapsed time of the failed operation, absent from historical events. */
  durationMs: z.number().int().nonnegative().optional(),
  /** The deadline `durationMs` ran against, when the operation had one. */
  budgetMs: z.number().int().positive().optional(),
  /** The guard that refused a write, and where its owner checked it. */
  origin: operationalLabelSchema.optional(),
  checkpoint: operationalLabelSchema.optional(),
  /** A host-side operation the failure came from, such as a Tavern host read. */
  hostOperation: operationalLabelSchema.optional(),
  /** The release of the separately deployed host that reported the failure. */
  hostRelease: operationalLabelSchema.optional(),
  /** The sign-in state the page last confirmed; the failure itself never says the user signed out. */
  sessionBefore: operationalLabelSchema.optional(),
  /** What is known of each submitted write, in order; at most 16 are listed. */
  writes: z.array(z.strictObject({
    target: operationalLabelSchema,
    outcome: operationalLabelSchema,
    elapsedMs: z.number().int().nonnegative().safe(),
  })).max(16).optional(),
  providerStatus: z.number().int().min(100).max(599).optional(),
  retryable: z.boolean().optional(),
  invalidVariables: z.array(operationalLabelSchema).max(16).optional(),
  /** Bounded label→counter facts, e.g. one check's closure usage. */
  counters: z.record(operationalLabelSchema, z.number().int().nonnegative().safe())
    .refine((counters) => Object.keys(counters).length <= 16, 'Too many counters')
    .optional(),
});

type SanitizedFields = z.output<typeof sanitizedErrorFields>;
export type SanitizedWorkshopError = {
  readonly [Key in keyof SanitizedFields]: Readonly<SanitizedFields[Key]>;
} & {
  readonly cause?: SanitizedWorkshopError;
};

export const sanitizedWorkshopErrorSchema: z.ZodType<SanitizedWorkshopError> = sanitizedErrorFields.extend({
  cause: z.lazy(() => sanitizedWorkshopErrorSchema).optional(),
});

export const sanitizedWorkshopFailureSchema = z.strictObject({
  schemaVersion: z.literal(WORKSHOP_FAILURE_SCHEMA_VERSION),
  event: z.literal('workshop.failure'),
  failureId: z.uuid(),
  level: z.enum(['warning', 'error', 'fatal']),
  runtime: workshopFailureRuntimeSchema,
  environment: workshopFailureEnvironmentSchema,
  boundary: workshopFailureBoundarySchema,
  subsystem: workshopFailureSubsystemSchema,
  operation: operationalLabelSchema,
  actionId: operationalLabelSchema.optional(),
  /** The status of the response, which is 2xx when reading its body failed. */
  httpStatus: z.number().int().min(200).max(599).optional(),
  httpCode: operationalLabelSchema.optional(),
  routeType: z.enum(['render', 'route', 'action', 'proxy']).optional(),
  method: z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']).optional(),
  requestId: operationalLabelSchema.optional(),
  endpoint: endpointSchema.optional(),
  route: routeSchema.optional(),
  renderDigest: renderDigestSchema.optional(),
  /** The step the error states, or the deepest Effect span, when the owner recorded no phase. */
  stage: operationalLabelSchema.optional(),
  executionId: operationalLabelSchema.optional(),
  workItemId: operationalLabelSchema.optional(),
  attempt: z.number().int().positive().max(1_000_000).optional(),
  /** Whether this failure ends the background execution; false when its runtime tries again. */
  terminal: z.boolean().optional(),
  retryable: z.boolean().optional(),
  outcome: workshopFailureOutcomeSchema.optional(),
  fault: failureFaultSchema.optional(),
  error: sanitizedWorkshopErrorSchema,
});

export type SanitizedWorkshopFailure = z.infer<
  typeof sanitizedWorkshopFailureSchema
>;

export type WorkshopFailureRuntime = z.infer<
  typeof workshopFailureRuntimeSchema
>;
export type WorkshopFailureEnvironment = z.infer<
  typeof workshopFailureEnvironmentSchema
>;
export type WorkshopFailureBoundary = z.infer<
  typeof workshopFailureBoundarySchema
>;
export type WorkshopFailureSubsystem = z.infer<
  typeof workshopFailureSubsystemSchema
>;
export type WorkshopFailureOutcome = z.infer<
  typeof workshopFailureOutcomeSchema
>;

export type WorkshopFailureContext = Readonly<{
  /** Existing local report identity; never sourced from a public request. */
  failureId?: string;
  level?: SanitizedWorkshopFailure['level'];
  boundary: WorkshopFailureBoundary;
  subsystem: WorkshopFailureSubsystem;
  operation: string;
  actionId?: string;
  httpStatus?: number;
  httpCode?: string;
  routeType?: SanitizedWorkshopFailure['routeType'];
  method?: string;
  /** Provider request identity (Cloudflare Ray ID); never a business ID. */
  requestId?: string;
  /** Query-free path of the request the failure belongs to. */
  endpoint?: string;
  /** The framework's route pattern, when no owner named the operation. */
  route?: string;
  /** Render digest the browser received for this server-rendered error. */
  renderDigest?: string;
  /** The deepest Effect span when the owner recorded no phase (`daoyuan.stage`). */
  stage?: string;
  /** Provider execution identity, such as a Workflow instance ID. */
  executionId?: string;
  /** Durable application work item that a background execution processes. */
  workItemId?: string;
  /** 1-based provider delivery or step attempt. */
  attempt?: number;
  /** Set by the layer that owns the retry: whether this failure was the execution's last. */
  terminal?: boolean;
  /** Whether the same work can succeed later without a change to its input. */
  retryable?: boolean;
  /** Known state effect; a lost acknowledgement is `unknown`, never `not_submitted`. */
  outcome?: WorkshopFailureOutcome;
  /** Already-sanitized output from an owner-specific projector. */
  errorProjection?: SanitizedWorkshopError;
}>;

/** The configured reporter accepts only the shared failure facts and optional request. */
export type WorkshopFailureReporter = (
  error: unknown,
  context: WorkshopFailureContext,
  request?: Request,
) => unknown;
