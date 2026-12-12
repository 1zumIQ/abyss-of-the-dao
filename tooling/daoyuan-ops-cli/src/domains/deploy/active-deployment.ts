import { blocked, failed } from '@daoyuan/cli/operation';
import type { CloudflareAccountCredentials } from '@daoyuan/cli/target';
import { z } from 'zod';

import { fetchWithin, type Waiting } from '../../kernel/waiting';
import type { WatchPaths } from './watch-paths';

/**
 * Read-only views of what a Worker actually serves: its active deployment
 * (the provider's authoritative traffic split) and, per version, the
 * Workers Builds record that produced it. Source commits come only from
 * that per-version build association, never from the newest build or a
 * branch head; a version without one stays explicitly unmapped.
 */
const API_BASE_URL = 'https://api.cloudflare.com/client/v4';
const REQUEST_TIMEOUT_MS = 30_000;

const responseSchema = z.looseObject({
  success: z.boolean(),
  errors: z.array(z.looseObject({ code: z.number().optional(), message: z.string() })).nullish(),
  result: z.unknown().optional(),
});
const deploymentsSchema = z.looseObject({
  deployments: z.array(z.looseObject({
    id: z.string(),
    created_on: z.string(),
    source: z.string().optional(),
    strategy: z.string().optional(),
    versions: z.array(z.looseObject({ version_id: z.string(), percentage: z.number() })),
    annotations: z.looseObject({ 'workers/message': z.string().optional(), 'workers/triggered_by': z.string().optional() }).optional(),
  })),
});
const buildSchema = z.looseObject({
  build_uuid: z.string(),
  status: z.string().nullish(),
  build_outcome: z.string().nullish(),
  created_on: z.string().nullish(),
  stopped_on: z.string().nullish(),
  trigger: z.looseObject({
    path_includes: z.array(z.string()).nullish(),
    path_excludes: z.array(z.string()).nullish(),
  }).nullish(),
  build_trigger_metadata: z.looseObject({
    commit_hash: z.string().nullish(),
    branch: z.string().nullish(),
    build_trigger_source: z.string().nullish(),
  }).nullish(),
});
const buildsByVersionSchema = z.looseObject({ builds: z.record(z.string(), buildSchema) });

export type BuildRecord = Readonly<{
  buildId: string;
  status: string | null;
  outcome: string | null;
  commit: string | null;
  branch: string | null;
  createdOn: string | null;
  stoppedOn: string | null;
  /** The watch paths of the trigger that ran the build. */
  watchPaths: WatchPaths | null;
}>;

/** Where a version's source commit comes from, or why it is unknown. */
export type SourceAssociation =
  | Readonly<{ available: true; build: BuildRecord }>
  | Readonly<{ available: false; reason: string }>;

export type ActiveVersion = Readonly<{ versionId: string; percentage: number; source: SourceAssociation }>;

export type DeploymentObservation = Readonly<{
  worker: string;
  observedAt: string;
  deployment: Readonly<{
    id: string;
    createdOn: string;
    source: string | null;
    message: string | null;
    versions: readonly ActiveVersion[];
  }> | null;
}>;

export type CloudflareFetch = typeof fetch;

type Request = Readonly<{
  credentials: CloudflareAccountCredentials;
  buildsApiToken: string;
  signal: AbortSignal;
  fetch?: CloudflareFetch;
  /** Runs the request deadline; tests pass a test clock. */
  runner?: Waiting['runner'];
}>;

class CloudflareRequestError extends Error {
  constructor(message: string, readonly httpStatus: number, options?: ErrorOptions) {
    super(message, options);
  }
}

async function get(path: string, request: Request): Promise<unknown> {
  const url = `${API_BASE_URL}/accounts/${request.credentials.accountId}${path}`;
  // Builds uses its own user-scoped token, including version associations and build logs.
  const apiToken = path.startsWith('/builds/') ? request.buildsApiToken : request.credentials.apiToken;
  let response: Response;
  let json: unknown;
  try {
    // The deadline covers reading the body: a response whose body stalls is cut off with it.
    ({ response, json } = await fetchWithin(async (signal) => {
      const answer = await (request.fetch ?? fetch)(url, {
        headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
        redirect: 'error',
        signal,
      });
      const read: unknown = await answer.json().catch((error: unknown) => {
        // A body that is not JSON is judged by its status below; a read cut off by the deadline or the network is not.
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      return { response: answer, json: read };
    }, { signal: request.signal, timeoutMs: REQUEST_TIMEOUT_MS, waitedFor: `Cloudflare API ${path}`, runner: request.runner }));
  } catch (error) {
    throw failed(`Could not reach the Cloudflare API for ${path}`, { cause: error });
  }
  const body = responseSchema.safeParse(json);
  if (!response.ok || !body.success || !body.data.success) {
    const message = body.success ? body.data.errors?.map((error) => error.message).join('; ') : undefined;
    throw new CloudflareRequestError(`Cloudflare answered HTTP ${response.status} for ${path}${message ? `: ${message}` : ''}`, response.status);
  }
  return body.data.result;
}

function buildRecord(build: z.infer<typeof buildSchema>): BuildRecord {
  return {
    buildId: build.build_uuid,
    status: build.status ?? null,
    outcome: build.build_outcome ?? null,
    commit: build.build_trigger_metadata?.commit_hash ?? null,
    branch: build.build_trigger_metadata?.branch ?? null,
    createdOn: build.created_on ?? null,
    stoppedOn: build.stopped_on ?? null,
    watchPaths: build.trigger
      ? { includes: build.trigger.path_includes ?? [], excludes: build.trigger.path_excludes ?? [] }
      : null,
  };
}

/** Builds for the given versions; unavailable build records leave each version unmapped with the reason. */
async function readBuildAssociations(versionIds: readonly string[], request: Request): Promise<ReadonlyMap<string, SourceAssociation>> {
  if (versionIds.length === 0) return new Map();
  let builds: Readonly<Record<string, z.infer<typeof buildSchema>>>;
  try {
    const query = new URLSearchParams({ version_ids: versionIds.join(',') });
    builds = buildsByVersionSchema.parse(await get(`/builds/builds?${query}`, request)).builds;
  } catch (error) {
    if (!(error instanceof CloudflareRequestError)) throw error;
    const reason = error.httpStatus === 401 || error.httpStatus === 403
      ? 'DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN cannot read Workers Builds; use a user-scoped token with Workers Builds read permission; the source commit is unknown'
      : `Workers Builds could not be read: ${error.message}`;
    return new Map(versionIds.map((id) => [id, { available: false, reason }]));
  }
  return new Map(versionIds.map((id) => {
    const build = builds[id];
    return [id, build
      ? { available: true, build: buildRecord(build) }
      // A Workers Build that does not leave Wrangler's output file where Builds reads it records no version either.
      : { available: false, reason: 'No Workers Builds record links this version to a build' }];
  }));
}

/** The Worker's active deployment and the build behind each of its versions. */
export async function observeDeployment(worker: string, request: Request & Readonly<{ now?: () => Date }>): Promise<DeploymentObservation> {
  let result: z.infer<typeof deploymentsSchema>;
  try {
    result = deploymentsSchema.parse(await get(`/workers/scripts/${encodeURIComponent(worker)}/deployments`, request));
  } catch (error) {
    if (error instanceof CloudflareRequestError && (error.httpStatus === 401 || error.httpStatus === 403)) {
      throw blocked(`The Cloudflare token cannot read ${worker} deployments (Workers Scripts Read)`, { missing: ['CLOUDFLARE_API_TOKEN'] });
    }
    if (error instanceof CloudflareRequestError) throw failed(error.message);
    throw error;
  }
  const observedAt = (request.now?.() ?? new Date()).toISOString();
  // The provider lists deployments newest first; the first is the one serving traffic.
  const active = result.deployments[0];
  if (!active) return { worker, observedAt, deployment: null };
  const sources = await readBuildAssociations(active.versions.map((version) => version.version_id), request);
  return {
    worker,
    observedAt,
    deployment: {
      id: active.id,
      createdOn: active.created_on,
      source: active.source ?? null,
      message: active.annotations?.['workers/message'] ?? null,
      versions: active.versions.map((version) => ({
        versionId: version.version_id,
        percentage: version.percentage,
        source: sources.get(version.version_id)!,
      })),
    },
  };
}

const scriptsSchema = z.array(z.looseObject({ id: z.string(), tag: z.string().optional() }));
const buildListSchema = z.array(buildSchema);

export type RecentBuilds =
  | Readonly<{ available: true; builds: readonly BuildRecord[] }>
  /** `forbidden` when the Builds token is refused, which no retry changes. */
  | Readonly<{ available: false; reason: string; forbidden: boolean }>;

/**
 * The Worker's most recent Workers Builds, newest first, for telling a
 * running, failed or successful-but-inactive candidate build apart.
 */
export async function readRecentBuilds(worker: string, request: Request): Promise<RecentBuilds> {
  try {
    const tag = scriptsSchema.parse(await get('/workers/scripts', request)).find((script) => script.id === worker)?.tag;
    if (!tag) return { available: false, reason: `Cloudflare lists no script tag for ${worker}`, forbidden: false };
    const builds = buildListSchema.parse(await get(`/builds/workers/${encodeURIComponent(tag)}/builds?per_page=20`, request));
    return {
      available: true,
      builds: builds.map(buildRecord).sort((left, right) => (right.createdOn ?? '').localeCompare(left.createdOn ?? '')),
    };
  } catch (error) {
    if (!(error instanceof CloudflareRequestError)) throw error;
    const forbidden = error.httpStatus === 401 || error.httpStatus === 403;
    return {
      available: false,
      reason: forbidden
        ? 'DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN cannot read Workers Builds; use a user-scoped token with Workers Builds read permission'
        : `Workers Builds could not be read: ${error.message}`,
      forbidden,
    };
  }
}

/** Whether a recorded commit is the candidate; a candidate may be abbreviated to at least 7 hex digits. */
export function sameCommit(recorded: string | null, candidate: string): boolean {
  return recorded !== null && recorded.toLowerCase().startsWith(candidate.toLowerCase());
}

export type CandidateMatch = Readonly<{
  /** Percentage of traffic served by versions built from the candidate. */
  candidatePercentage: number;
  /** Percentage served by versions without a source association. */
  unmappedPercentage: number;
  /** Builds of other commits serving traffic. */
  otherCommits: readonly string[];
  /** The candidate's newest Workers Build among the recent builds, if any. */
  candidateBuild: BuildRecord | null;
}>;

/** How much of the observed traffic the candidate serves, and its newest build. */
export function matchCandidate(observation: DeploymentObservation, candidate: string, recent?: RecentBuilds): CandidateMatch {
  const versions = observation.deployment?.versions ?? [];
  let candidatePercentage = 0;
  let unmappedPercentage = 0;
  const otherCommits = new Set<string>();
  for (const version of versions) {
    if (!version.source.available || version.source.build.commit === null) unmappedPercentage += version.percentage;
    else if (sameCommit(version.source.build.commit, candidate)) candidatePercentage += version.percentage;
    else otherCommits.add(version.source.build.commit);
  }
  const candidateBuild = recent?.available ? recent.builds.find((build) => sameCommit(build.commit, candidate)) ?? null : null;
  return { candidatePercentage, unmappedPercentage, otherCommits: [...otherCommits], candidateBuild };
}
