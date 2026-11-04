import type { CloudflareAccountCredentials, Target } from '@daoyuan/cli/target';
import type { CloudflareWafSyncDependencies, CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';

/**
 * What App libraries implement for the CLI's capabilities. A provision does
 * one App-specific job per method and returns plain values; steps, outcomes
 * and envelope data belong to the capability. Methods may throw the outcome
 * errors of `@daoyuan/cli/operation` when the App owns the message.
 */
export type ProvisionContext = Readonly<{
  /** Absolute root of the declaring App's workspace. */
  workspaceRoot: string;
  repositoryRoot: string;
  environment: Readonly<Record<string, string | undefined>>;
  log: (message: string) => void;
  signal: AbortSignal;
}>;

/** A Worker's build and dry-run deploy, for `deploy check`. */
export interface DeployProvision {
  /** Validates the deployment input before the build. */
  readInput?(target: Target, context: ProvisionContext): Promise<void>;
  build?(target: Target, context: ProvisionContext): Promise<void>;
  /** Dry-runs the deploy and returns the repository-independent bundle directory it wrote, if any. */
  dryRun(target: Target, context: ProvisionContext): Promise<Readonly<{ outdir?: string }>>;
}

/** A Worker's runtime environment gate, for `verify env`. */
export interface RuntimeEnvironmentProvision {
  load(context: ProvisionContext): Promise<Readonly<{
    environment: Readonly<Record<string, string | undefined>>;
    loadedEnvFiles: readonly string[];
  }>>;
  validate(environment: Readonly<Record<string, string | undefined>>): readonly Readonly<{ variable: string }>[];
}

/** One WAF ruleset: the phases and rule toolkit `syncCloudflareWafPhases` reconciles. */
export type WafRuleset = CloudflareWafSyncOptions;

export type WafEmergencyDependencies = Pick<CloudflareWafSyncDependencies, 'readPhase' | 'updateRule' | 'log'>;

/** A ruleset's per-target emergency stop rule, for `waf emergency`. */
export interface WafEmergencyProvision {
  set(
    request: Readonly<{ environment: Target; active: boolean; apply: boolean }>,
    dependencies: WafEmergencyDependencies,
  ): Promise<Readonly<{ changed: boolean }>>;
}

export type DatabasePurpose = 'preflight' | 'migrate' | 'verify-remote';

export type MigrationJournal = Readonly<{ entryCount: number; waterline: Readonly<{ hash: string }> | null }>;

/** The App database the `db` commands address. */
export interface DatabaseProvision {
  /** Resolves the connection for one target; blocks on missing or invalid configuration. */
  connection(target: Target, purpose: DatabasePurpose, context: ProvisionContext): Promise<unknown>;
  preflight(target: Target, connection: unknown): Promise<Readonly<{
    data: Readonly<{ databaseName: string; roleName: string; journal: MigrationJournal; activity: unknown }>;
  }>>;
  migrationPlan(): readonly Readonly<{ tag: string; hash: string }>[];
  migrate(
    target: Target,
    connection: unknown,
    plan: readonly Readonly<{ tag: string; hash: string }>[],
  ): Promise<Readonly<{ alreadyAppliedCount: number; applied: readonly string[] }>>;
  verifyRemote(target: Target, connection: unknown): Promise<unknown>;
}

export type IdentityPurpose = 'bootstrap-admin' | 'grant-admin' | 'grant-moderator';

/** Operator role grants against the App database. */
export interface IdentityProvision {
  environment(target: Target, purpose: IdentityPurpose, context: ProvisionContext): Promise<unknown>;
  /** Confirms the connection reaches the expected read-write target. */
  checkTarget(target: Target, environment: unknown): Promise<void>;
  bootstrapAdmin(
    request: Readonly<{ target: Target; publisherId: string; apply: boolean }>,
    environment: unknown,
  ): Promise<Readonly<Record<string, unknown>>>;
  grantRole(
    request: Readonly<{ target: Target; publisherId: string; role: 'admin' | 'moderator'; apply: boolean }>,
    environment: unknown,
  ): Promise<Readonly<{ mode: string }>>;
}

/** Cloudflare account credentials for a target's R2 buckets. */
export interface StorageCredentials {
  credentials(target: Target, context: ProvisionContext): Promise<CloudflareAccountCredentials>;
}

export type StorageSyncResult = Readonly<{ state: string }>;

/** R2 bucket CORS policies, for `storage cors sync`. */
export interface BucketCorsProvision extends StorageCredentials {
  sync(
    request: Readonly<{ target: Target; bucket: 'private' | 'public'; apply: boolean; credentials: CloudflareAccountCredentials }>,
    context: ProvisionContext,
  ): Promise<StorageSyncResult>;
}

/** Script Review storage, for `storage lifecycle sync` and `storage review-sdk publish`. */
export interface ScriptReviewProvision extends StorageCredentials {
  syncLifecycle(
    request: Readonly<{ target: Target; apply: boolean; credentials: CloudflareAccountCredentials }>,
    context: ProvisionContext,
  ): Promise<StorageSyncResult>;
  publishSdk(
    request: Readonly<{ target: Target; commit: string; apply: boolean }>,
    context: ProvisionContext,
  ): Promise<Readonly<Record<string, unknown>>>;
}

export type RevalidationSmokeRequest = Readonly<{ target: Target; request?: string; page?: string; control?: string }>;

/** The deployed cache revalidation smoke, for `verify smoke-revalidation`. */
export interface RevalidationSmokeProvision {
  /** Validates the request; throws a plain error naming the invalid input. */
  command(request: RevalidationSmokeRequest): Readonly<{ target: Target; message: Readonly<{ kind: string }> }>;
  /** Prepares the Queue trigger; blocks when the target's input is unusable. */
  prepare(command: ReturnType<RevalidationSmokeProvision['command']>, context: ProvisionContext): Promise<unknown>;
  run(smoke: unknown): Promise<Readonly<Record<string, unknown>>>;
}

/** The deployed image delivery probe, for `verify image-cache`. */
export interface ImageCacheProvision {
  /** Validates the URLs; throws a plain error naming the invalid one. */
  options(request: Readonly<{ origin: string; imageUrl: string }>): unknown;
  verify(options: unknown): Promise<Readonly<{ verified: boolean; error?: string }>>;
}

/** The Character Creator Regex artifact, for `creator build`. */
export interface CreatorProvision {
  build(
    request: Readonly<{ workshopOrigin: string; outputDirectory: string; includeDebug: boolean }>,
    context: ProvisionContext,
  ): Promise<Readonly<{
    buildId: string;
    regex: Readonly<{ id: string; replaceString: string }>;
    regexPath: string;
    outputDirectory: string;
    debugHtmlPath: string | null;
    guidancePath: string | null;
  }>>;
}

export type ScriptChannel = 'preview' | 'prod';

/** Scripts CDN builds, releases and Cache Rules, for the `scripts` commands. */
export interface ScriptsProvision {
  build(channel: ScriptChannel, context: ProvisionContext): Promise<Readonly<{
    manifest: Readonly<{ channel: string; releaseId: string; generatedAt: string; assetOrigin: string; appOrigin: string }>;
    outputDirectory: string;
  }>>;
  publish(
    request: Readonly<{ channel: ScriptChannel; appOrigin?: string; promote?: string; allowDirty: boolean; dryRun: boolean }>,
    context: ProvisionContext,
  ): Promise<void>;
  /** Validates the release request; throws a plain error naming the problem. */
  resolveRelease(request: Readonly<{ channel: ScriptChannel; appOrigin?: string }>): unknown;
  planRelease(release: unknown, context: ReleaseContext): Promise<Readonly<{ blockers: readonly unknown[] }>>;
  runRelease(release: unknown, context: ReleaseContext): Promise<Readonly<Record<string, unknown>>>;
  /** The zone and Cloudflare token for Cache Rules; blocks when either is unavailable. */
  cacheRulesAccess(zoneId: string | undefined, context: ProvisionContext): Promise<Readonly<{ zoneId: string; token: string }>>;
  syncCacheRules(
    request: Readonly<{ apply: boolean; zoneId: string; token: string }>,
    context: ProvisionContext,
  ): Promise<Readonly<{ update: readonly unknown[]; add: readonly unknown[] }>>;
}

/** A release reports its own steps through the capability. */
export type ReleaseContext = ProvisionContext & Readonly<{
  runStep<T>(name: string, run: () => Promise<T>): Promise<T>;
}>;

export type ImageSyncSummary = Readonly<{
  sourceCount: number;
  skippedCount: number;
  uploadedKeys: readonly string[];
  plannedUploadKeys: readonly string[];
  failures: readonly unknown[];
}>;

export type ImageCleanupResult = Readonly<{
  directory: string;
  referencedKeys: readonly string[];
  unusedKeys: readonly string[];
  deletedKeys: readonly string[];
}>;

/** Catalog image assets in R2, for the `assets images` commands. Manifests are opaque to the CLI. */
export interface ImagesProvision {
  /** Absolute path of the checked-in image manifest. */
  readonly manifestPath: string;
  /** The selected registered versions; fails naming the registered ones. */
  selectVersions(selection: Readonly<{ versions?: readonly string[]; all: boolean }>): readonly string[];
  readCatalog(versions: readonly string[], all: boolean): Readonly<{ entries: unknown; current: unknown }>;
  sync(
    request: Readonly<{ entries: unknown; current: unknown; cdnBaseUrl: string; force: boolean; dryRun: boolean; verifyContent: boolean }>,
    context: ProvisionContext,
  ): Promise<Readonly<{ manifest: unknown; summary: ImageSyncSummary }>>;
  diff(current: unknown, next: unknown): Readonly<{ added: readonly string[]; removed: readonly string[]; changed: readonly string[] }>;
  writeManifest(manifest: unknown): void;
  /** The cleanup prefix; throws a plain error naming the invalid one. */
  cleanupDirectory(directory: string | undefined): string;
  readCleanupManifest(): unknown;
  /** The R2 client for cleanup; blocks when credentials are unavailable. */
  cleanupClient(context: ProvisionContext): Promise<unknown>;
  clean(request: Readonly<{ manifest: unknown; directory: string; apply: boolean; client: unknown }>): Promise<ImageCleanupResult>;
}

/** Whether every owner's historical resources fit the private-blob allowance. */
export type EntryContentBackfillCapacityResult = Readonly<{
  passed: boolean;
  overCapacityOwners: readonly unknown[];
}>;

/** The maintenance-window Regex/script resource backfill, for the `db entry-content-*` commands. */
export interface EntryContentBackfillProvision {
  /** Opens the target's database and private store; blocks on missing configuration. */
  environment(target: Target, context: ProvisionContext): Promise<unknown>;
  /** Read-only inventory with the private-blob capacity preflight. */
  plan(environment: unknown): Promise<Readonly<{ packageCount: number; capacity: EntryContentBackfillCapacityResult }>>;
  /** Refuses to convert anything, and writes nothing, when the capacity preflight fails. */
  apply(environment: unknown, options: Readonly<{ maxPackages: number }>): Promise<Readonly<{
    capacity: EntryContentBackfillCapacityResult;
    convertedPackages: readonly string[];
    failedPackages: readonly unknown[];
    remainingPackageCount: number;
  }>>;
  verify(environment: unknown): Promise<Readonly<{ verified: boolean }>>;
  close(environment: unknown): Promise<void>;
}

/** Provisions a single App supplies, by name. */
export type Provisions = Readonly<{
  database: DatabaseProvision;
  identity: IdentityProvision;
  bucketCors: BucketCorsProvision;
  scriptReview: ScriptReviewProvision;
  revalidationSmoke: RevalidationSmokeProvision;
  imageCache: ImageCacheProvision;
  creator: CreatorProvision;
  scripts: ScriptsProvision;
  images: ImagesProvision;
  entryContentBackfill: EntryContentBackfillProvision;
}>;

export type ProvisionName = keyof Provisions;

export const PROVISION_NAMES = [
  'database',
  'identity',
  'bucketCors',
  'scriptReview',
  'revalidationSmoke',
  'imageCache',
  'creator',
  'scripts',
  'images',
  'entryContentBackfill',
] as const satisfies readonly ProvisionName[];
