import { PLACEHOLDER_FAILURE_ID, RAY_ID, RENDER_DIGEST } from '@daoyuan/monitoring/failure-facts';
import * as z from 'zod';

/**
 * The one failure reference every DaoYuan runtime shares: the same ID in the
 * Workers Logs record, the HTTP response, the Sentry event and the report a
 * user copies. Browser-safe; no SDK or runtime imports.
 */

/** Response header carrying the server failure ID on every Wiki, Workshop and Worker failure response. */
export const FAILURE_ID_HEADER = 'X-DaoYuan-Failure-Id';

/**
 * Workshop's original header. Workshop keeps sending it beside
 * {@link FAILURE_ID_HEADER} while shipped Scripts releases and open pages read it.
 */
export const LEGACY_WORKSHOP_FAILURE_ID_HEADER = 'X-Workshop-Failure-Id';

/** Cloudflare's Ray ID on a proxied response: the Workers Logs `$metadata.requestId` of that request. */
export const RAY_ID_HEADER = 'cf-ray';

export const failureIdSchema = z.uuid().refine((value) => value !== PLACEHOLDER_FAILURE_ID);

const rayIdSchema = z.string().regex(RAY_ID);

/** Sixteen random bytes. A reference needs to be unique, not secret, so a runtime without Web Crypto still gets one. */
function referenceBytes(): Uint8Array {
  const bytes = new Uint8Array(16);
  try {
    return crypto.getRandomValues(bytes);
  } catch {
    return bytes.map(() => Math.floor(Math.random() * 256));
  }
}

/** A new random failure ID (UUID v4). `crypto.randomUUID` is absent outside secure contexts, so it is not used. */
export function createFailureId(): string {
  const bytes = referenceBytes();
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A failure ID that may identify a record, or null. */
export function parseFailureId(value: unknown): string | null {
  const parsed = failureIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The server failure ID a response carries, from the shared header or
 * Workshop's original one. Untrusted input: only a valid UUID is returned.
 */
export function readFailureIdHeader(headers: Headers): string | null {
  try {
    return parseFailureId(headers.get(FAILURE_ID_HEADER))
      ?? parseFailureId(headers.get(LEGACY_WORKSHOP_FAILURE_ID_HEADER));
  } catch {
    // Headers that cannot be read name no failure; the response they came with is handled by its reader.
    return null;
  }
}

export type FailureIdHeaderOptions = Readonly<{
  /** Also send Workshop's original header for readers that predate the shared one. */
  legacyWorkshop?: boolean;
}>;

/** Sets the failure ID headers on mutable response headers. */
export function setFailureIdHeaders(
  headers: Headers,
  failureId: string,
  options: FailureIdHeaderOptions = {},
): void {
  headers.set(FAILURE_ID_HEADER, failureId);
  if (options.legacyWorkshop === true) headers.set(LEGACY_WORKSHOP_FAILURE_ID_HEADER, failureId);
}

/** The failure ID header entries for a response being constructed. */
export function failureIdHeaderEntries(
  failureId: string | null | undefined,
  options: FailureIdHeaderOptions = {},
): Record<string, string> {
  if (failureId === null || failureId === undefined) return {};
  return {
    [FAILURE_ID_HEADER]: failureId,
    ...(options.legacyWorkshop === true ? { [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: failureId } : {}),
  };
}

/**
 * The Cloudflare Ray ID of a response the browser received, which locates the
 * Worker invocation in Workers Logs even when no failure record carries an ID.
 */
export function readRayIdHeader(headers: Headers): string | null {
  try {
    const parsed = rayIdSchema.safeParse(headers.get(RAY_ID_HEADER));
    return parsed.success ? parsed.data : null;
  } catch {
    // Headers that cannot be read name no invocation.
    return null;
  }
}

/**
 * A React render digest: the value vinext returns from React's render
 * `onError` for a reportable server error. It hashes the error's message and
 * stack (djb2, as Next.js does) into an unsigned 32-bit decimal. Navigation
 * signals use named digests (`NEXT_REDIRECT;…`, `NEXT_HTTP_ERROR_FALLBACK;…`)
 * and are not render digests.
 */
export const renderDigestSchema = z.string().regex(RENDER_DIGEST);

/**
 * The render digest a server-rendered error carries, or null. The RSC payload,
 * the HTML and the browser error boundary's error carry the same value the
 * framework's `onRequestError` sees on the error, so both sides read it here:
 * the server records it, and a browser error that carries one was recorded by
 * the server and is not reported again. The same failure on another request
 * has the same digest; it identifies the failure, not the occurrence.
 */
export function readRenderDigest(error: unknown): string | null {
  try {
    if ((typeof error !== 'object' || error === null) && typeof error !== 'function') return null;
    const parsed = renderDigestSchema.safeParse(Reflect.get(error, 'digest'));
    return parsed.success ? parsed.data : null;
  } catch {
    // A thrown value whose `digest` cannot be read carries none; the value itself is still reported.
    return null;
  }
}

/** Sentry tags every producer sets with the same meaning, whatever its app. */
export const DAOYUAN_FAILURE_TAGS = {
  /** This report's failure ID; also the response header and the Workers Logs record. */
  failureId: 'daoyuan.failure_id',
  /** One user action across runtimes, such as a Workshop page and its Tavern controller. */
  actionId: 'daoyuan.action_id',
  /** Cloudflare Ray ID of the HTTP request that failed or was answered. */
  requestId: 'daoyuan.request_id',
  /** Durable work item: publication, validation run, submission. */
  workItemId: 'daoyuan.work_item_id',
  /** Provider execution such as a Workflow instance. */
  executionId: 'daoyuan.execution_id',
  /** The owner's fixed operation name. */
  operation: 'daoyuan.operation',
  /** The deepest known step of that operation that failed. */
  stage: 'daoyuan.stage',
  /** The owner's specific failure reason or code. */
  reason: 'daoyuan.reason',
  /** The known state effect of a write, from `FAILURE_OUTCOMES`. */
  outcome: 'daoyuan.outcome',
  /** The shared dependency that failed below the operation. */
  component: 'daoyuan.component',
  /** 1-based delivery or step attempt of a background execution. */
  attempt: 'daoyuan.attempt',
  /** Whether that execution ends with this failure (`true`) or its runtime tries again (`false`). */
  terminal: 'daoyuan.terminal',
  /** The framework's route pattern of a failed render or handler. */
  route: 'daoyuan.route',
  /** Release of the separately deployed host a browser failure came from. */
  hostRelease: 'daoyuan.host_release',
  /** Render digest of a server-rendered error: the reference its browser error screen shows. */
  renderDigest: 'daoyuan.render_digest',
  /** The Worker isolate that ran the invocation; joins the invocations one isolate ran together. */
  isolateId: 'daoyuan.isolate_id',
} as const;

/**
 * Workshop's own searchable tags that more than one reporter sets: its server,
 * its page and the separately released Tavern controller, so one search finds
 * every side of an action. A tag with one producer stays there.
 */
export const WORKSHOP_FAILURE_TAGS = {
  failureId: 'workshop.failure_id',
  actionId: 'workshop.action_id',
  operation: 'workshop.operation',
  stage: 'workshop.stage',
  field: 'workshop.field',
  reason: 'workshop.reason',
  classification: 'workshop.classification',
  origin: 'workshop.origin',
  checkpoint: 'workshop.checkpoint',
  hostOperation: 'workshop.host_operation',
} as const;

export type DaoYuanFailureTagInput = Readonly<Partial<Record<keyof typeof DAOYUAN_FAILURE_TAGS, unknown>>>;

/** Sentry keeps tag values up to 200 characters; labels stay single-line identifiers. */
const tagValueSchema = z.string().min(1).max(200).regex(/^[^\s]+$/u);

/**
 * The shared correlation tags for a report. Values that are not short
 * single-token labels are omitted rather than truncated, so a tag never
 * carries free text or a partial identifier.
 */
export function daoyuanFailureTags(input: DaoYuanFailureTagInput): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const [key, tag] of Object.entries(DAOYUAN_FAILURE_TAGS) as [keyof typeof DAOYUAN_FAILURE_TAGS, string][]) {
    const raw = input[key];
    const value = typeof raw === 'boolean' || (typeof raw === 'number' && Number.isSafeInteger(raw)) ? String(raw) : raw;
    const parsed = tagValueSchema.safeParse(value);
    if (parsed.success) tags[tag] = parsed.data;
  }
  return tags;
}

/**
 * Local development and tests never send events to Sentry: their DSN is a
 * shared Preview project, and their events carry workstation paths and source.
 * Deployed environments (`production`, `preview`) and an unset name report.
 */
export function isReportingEnvironment(environment: string | null | undefined): boolean {
  return environment !== 'development' && environment !== 'test';
}
