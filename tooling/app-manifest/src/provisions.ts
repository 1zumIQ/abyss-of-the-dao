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

export interface WikiHistoryProvision {
  prune(
    request: Readonly<{ target: Target; runIds: readonly string[]; revisionIds: readonly string[]; apply: boolean }>,
    context: ProvisionContext,
  ): Promise<Readonly<Record<string, unknown>> & Readonly<{ applied: boolean; blockers: readonly unknown[] }>>;
}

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
  readCatalog(versions: readonly string[]): Readonly<{ entries: unknown; current: unknown }>;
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

/** Completion of one package's read-only preflight or committed conversion. */
export type EntryContentBackfillProgress = Readonly<{
  phase: 'preflight' | 'conversion';
  packageRecordId: string;
  completedPackages: number;
  totalPackages: number;
  status: 'passed' | 'failed';
  durationMs: number;
  reason?: string;
}>;

type EntryContentBackfillProgressOptions = Readonly<{
  onProgress?: (progress: EntryContentBackfillProgress) => void;
}>;

/** The maintenance-window Regex/script resource backfill, for the `db entry-content-*` commands. */
export interface EntryContentBackfillProvision {
  /** Opens the target's database and private store; blocks on missing configuration. */
  environment(target: Target, context: ProvisionContext): Promise<unknown>;
  /** Read-only inventory with the private-blob capacity preflight. */
  plan(environment: unknown, options?: EntryContentBackfillProgressOptions): Promise<Readonly<{ packageCount: number; capacity: EntryContentBackfillCapacityResult }>>;
  /** Refuses to convert anything, and writes nothing, when the capacity preflight fails. */
  apply(environment: unknown, options: EntryContentBackfillProgressOptions & Readonly<{ maxPackages: number }>): Promise<Readonly<{
    capacity: EntryContentBackfillCapacityResult;
    convertedPackages: readonly string[];
    failedPackages: readonly unknown[];
    remainingPackageCount: number;
  }>>;
  verify(environment: unknown): Promise<Readonly<{ verified: boolean }>>;
  close(environment: unknown): Promise<void>;
}

/** One disposable Tavern fixture's identity and host state, for `tavern fixture`. */
export type TavernFixtureStatus = Readonly<{
  manifestPath: string;
  instanceId: string;
  url: string;
  port: number;
  modelUrl: string;
  root: string;
  dataRoot: string;
  pinned: Readonly<{ tavern: string; helper: string }> | null;
  installed: Readonly<{ tavern: string | null; helper: string | null }>;
  host: Readonly<{ pid: number; running: boolean; startedAt: string }> | null;
  served: Readonly<{ reachable: boolean; kind?: string; instanceId?: string }>;
  ready: boolean;
}>;

/**
 * Disposable loopback Tavern fixtures, for `tavern fixture`. Each method
 * addresses one absolute `fixture.json`; a port occupied by anything else is
 * a failure naming the occupant, never a reason to attach to or stop it.
 */
export interface TavernFixtureProvision {
  create(
    request: Readonly<{
      dependencies: string;
      scenarioPath: string;
      port: number;
      tavernSource?: string;
      helperSource?: string;
      readyTimeoutMs: number;
    }>,
    context: ProvisionContext,
  ): Promise<Readonly<{ status: TavernFixtureStatus }>>;
  start(
    request: Readonly<{ manifestPath: string; readyTimeoutMs: number }>,
    context: ProvisionContext,
  ): Promise<Readonly<{ status: TavernFixtureStatus; reused: boolean }>>;
  status(manifestPath: string): Promise<TavernFixtureStatus>;
  stop(manifestPath: string): Promise<Readonly<{ stopped: boolean; status: TavernFixtureStatus }>>;
  planClean(manifestPath: string): Promise<Readonly<{ status: TavernFixtureStatus; removes: string }>>;
  clean(manifestPath: string): Promise<Readonly<{ stopped: boolean; removed: string }>>;
}

export type CardFileInspection = Readonly<{
  format: 'png' | 'json';
  /** Formal name in `data.name`, when the card decodes. */
  formalName: string | null;
  detectedCoreVersion: string | null;
  /** Reasons the card cannot be used as an exact source. */
  problems: readonly string[];
  /** The full inspection: digests, PNG chunks and CRCs, payload agreement, counts. */
  report: Readonly<Record<string, unknown>>;
}>;

export type InputState = 'created' | 'reused' | 'updated' | 'conflict' | 'unavailable';

export type CardExtraction = Readonly<{
  coreVersion: string;
  series: string;
  /** Repository-relative exact source and its state; `conflict` never overwrites. */
  source: Readonly<{ path: string; state: InputState }>;
  cover: Readonly<{ path: string; state: InputState }>;
  inspection: CardFileInspection;
  provenance: Readonly<Record<string, unknown>>;
}>;

export type CardSourceReference = Readonly<{
  /** A registered or extracted exact version. */
  coreVersion?: string;
  /** A PNG or JSON card, absolute or relative to the repository root. */
  cardPath?: string;
}>;

export type VersionRegistrationRequest = Readonly<{
  coreVersion: string;
  from?: string;
  series?: string;
  label?: string;
  formalName?: string;
  aliases?: readonly string[];
  profile?: 'base' | 'treasure' | 'expanded';
  inheritsFrom?: string;
  characterPools?: boolean;
  opening?: boolean;
  keepSelection: boolean;
  publish: boolean;
  makeDefault: boolean;
  termIndexLatest: boolean;
  apply: boolean;
}>;

export type ImageSnapshotRefresh = Readonly<{
  series: string;
  path: string;
  state: InputState;
  sourceRevision: string | null;
  entityCount: number;
  entities: Readonly<{ added: readonly string[]; removed: readonly string[]; changed: readonly string[] }>;
  sourceUrls: Readonly<{ added: readonly string[]; removed: readonly string[] }>;
}>;

export type SummaryMaintenance = Readonly<{
  series: string;
  path: string;
  written: boolean;
  /** Action per selected record: skipped, reused, manual, generated, locked, unchanged or pending. */
  records: readonly Readonly<{ id: string; action: string }>[];
}>;

/** Exact game-card inputs, version registration, image snapshots and term summaries, for the `version` commands. */
export interface CatalogVersionsProvision {
  /** Reads a card strictly as data; never executes its content. */
  inspectCard(cardPath: string, context: ProvisionContext): Promise<CardFileInspection>;
  /** Saves the exact source and metadata-free cover; writes only with `apply` and never overwrites a differing source. */
  extract(
    request: Readonly<{ cardPath: string; coreVersion: string; series?: string; apply: boolean }>,
    context: ProvisionContext,
  ): Promise<CardExtraction>;
  diff(request: Readonly<{ from: string; to: CardSourceReference }>, context: ProvisionContext): Promise<Readonly<{
    summary: Readonly<Record<string, unknown>>;
    diff: unknown;
  }>>;
  /** Plans or applies one `VERSION_DEFINITIONS` registration; a rerun is a no-op. */
  register(request: VersionRegistrationRequest, context: ProvisionContext): Promise<Readonly<{
    series: string;
    path: string;
    changes: readonly string[];
    reused: readonly string[];
    card: Readonly<Record<string, unknown>>;
    written: boolean;
  }>>;
  /** Compares a candidate ImageIndex snapshot (a local file, or an explicit upstream fetch) with the series input. */
  refreshImages(
    request: Readonly<{ series: string; filePath?: string; revision?: string; fetch: boolean; apply: boolean }>,
    context: ProvisionContext,
  ): Promise<ImageSnapshotRefresh>;
  /** Plans or updates one series' summaries from a staging catalog build; a provider is called only with `llm`. */
  summaries(
    request: Readonly<{
      series: string;
      recordIds: readonly string[];
      reviewedPath?: string;
      llm: boolean;
      apply: boolean;
      stagingRoot: string;
    }>,
    context: ProvisionContext,
  ): Promise<SummaryMaintenance>;
  /** Absolute inputs whose newest source commit time is the catalog timestamp. */
  timestampInputs(): readonly string[];
}

export type VersionCheck = Readonly<{
  name: string;
  status: 'passed' | 'failed' | 'review';
  detail: string;
  items?: readonly string[];
}>;

export type CompatibilityReport = Readonly<{
  from: string;
  to: string;
  /** Mechanically decided evidence (`passed`/`failed`) and facts that need semantic review (`review`). */
  checks: readonly VersionCheck[];
  /** Digest of the `review` checks; passing it back as reviewed accepts exactly those facts. */
  reviewDigest: string | null;
}>;

export type VersionArtifact = Readonly<{
  path: string;
  label: string;
  coreVersion?: string;
  state: 'current' | 'stale' | 'missing';
}>;

/** Reviewed CardManifest, character-pool and opening generation, for the `version` commands. */
export interface CardVersionsProvision {
  checkCompatibility(request: Readonly<{ from: string; to: CardSourceReference }>, context: ProvisionContext): Promise<CompatibilityReport>;
  planArtifacts(context: ProvisionContext): Promise<readonly VersionArtifact[]>;
  writeArtifacts(context: ProvisionContext): Promise<void>;
  /** Registration, generated freshness, historical stability and the selected card's behavior. */
  validate(request: Readonly<{ coreVersion?: string }>, context: ProvisionContext): Promise<readonly VersionCheck[]>;
}

/** Native authoring formats parsed by Editor, without loading its graph in the CLI. */
export interface WorkshopAuthoringProvision {
  prepareUpdate(section: 'basic' | 'relations', value: unknown, expectedRevision: number): unknown;
  prepareConversion(entry: unknown, targetType: 'worldbook' | 'character'): unknown;
  prepareImport(input: Readonly<{
    text: string;
    existingEntries: readonly Readonly<{ type: string; localId: string | number | null }>[];
  }>): Readonly<{
    canImport: boolean;
    format: string | null;
    counts: Readonly<Record<string, number>>;
    issues: readonly Readonly<{ severity: string; code: string; path: string; message: string }>[];
    commandVersion: number;
    contentVersion: number;
    entries: readonly unknown[];
    resources: readonly Readonly<{ resourceKind: 'regex' | 'script'; nativeJson: string }>[];
  }>;
}

/** One builtin Wiki Dataset produced from the checkout. */
export type WikiBuiltinDataset = Readonly<{
  datasetId: string;
  manifestRevision: string;
  entryCount: number;
  /** The manifest and every immutable key it reaches, each with its exact stored bytes. */
  resources: readonly Readonly<{ key: string; value: string }>[];
}>;

/** The manifest a builtin Dataset has selected in the target database. */
export type WikiBuiltinSelection = Readonly<{ datasetId: string; manifestRevision: string }>;

/**
 * A target's Workshop Worker, Wiki Dataset namespace and publication Workflow,
 * from checked-in configuration. The Worker name also names the environment's
 * AI Gateways: `<workerName>-wiki` and `<workerName>-script-review`.
 */
export type WikiPublicationDestination = Readonly<{ workerName: string; namespaceId: string; workflowName: string }>;

/**
 * A run of the publication Workflow an operator starts: a projection of
 * current selections, or a takedown of one Workshop entry's retained bytes.
 */
export type WikiOperatorRun =
  | Readonly<{ task: 'publish' }>
  | Readonly<{ task: 'takedown'; entry: Readonly<{ packageId: string; entryId: string }> }>;

/** Builtin Wiki Dataset production and selection and the Wiki SDK, for the `wiki` commands and `storage wiki-sdk publish`. */
export interface WikiPublicationProvision extends StorageCredentials {
  /** How long retention keeps a key no retained catalog reaches, counted from its write time. */
  readonly retentionMs: number;
  /** Blocks when the target names no Worker or binds no Dataset namespace or publication Workflow. */
  destination(target: Target, context: ProvisionContext): Promise<WikiPublicationDestination>;
  /** Every builtin Dataset of this checkout; the same checkout yields the same bytes. */
  produce(context: ProvisionContext): Promise<readonly WikiBuiltinDataset[]>;
  /** The target database; blocks on missing configuration and fails on a mismatched target. */
  database(target: Target, context: ProvisionContext): Promise<unknown>;
  readSelections(database: unknown): Promise<readonly WikiBuiltinSelection[]>;
  /** One conditional selection in its own transaction; `conflict` changed nothing. */
  select(
    database: unknown,
    request: Readonly<{ datasetId: string; expected: string | null; manifestRevision: string }>,
  ): Promise<'selected' | 'unchanged' | 'conflict'>;
  /**
   * The fingerprint a publication of the target's current selections, builtin
   * and Workshop, writes into its catalog. It covers this checkout's
   * projection formats, so it equals a published catalog's only when the
   * deployed Workshop projects in the same formats.
   */
  readSelectionFingerprint(database: unknown): Promise<string>;
  /** The parameters of one run of the publication Workflow that an operator starts. */
  workflowParams(run: WikiOperatorRun): unknown;
  /** Replaces the builtin reference tree of a Wiki SDK checkout with the one this checkout produces. */
  exportReferences(
    request: Readonly<{ sdkDirectory: string }>,
    context: ProvisionContext,
  ): Promise<Readonly<{
    directory: string;
    files: number;
    versions: readonly Readonly<{ version: string; characters: number; lore: number }>[];
  }>>;
  /** Plans, or with `apply` uploads, one Wiki SDK commit to the target's private bucket. */
  publishSdk(
    request: Readonly<{ target: Target; commit: string; apply: boolean }>,
    context: ProvisionContext,
  ): Promise<Readonly<Record<string, unknown>>>;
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
  tavernFixture: TavernFixtureProvision;
  catalogVersions: CatalogVersionsProvision;
  cardVersions: CardVersionsProvision;
  workshopAuthoring: WorkshopAuthoringProvision;
  wikiPublication: WikiPublicationProvision;
  wikiHistory: WikiHistoryProvision;
}>;

export type ProvisionName = keyof Provisions;

/** Every provision, once; the record makes a missing or unknown name a type error. */
const provisionNameSet = {
  database: true,
  identity: true,
  bucketCors: true,
  scriptReview: true,
  revalidationSmoke: true,
  imageCache: true,
  creator: true,
  scripts: true,
  images: true,
  entryContentBackfill: true,
  tavernFixture: true,
  catalogVersions: true,
  cardVersions: true,
  workshopAuthoring: true,
  wikiPublication: true,
  wikiHistory: true,
} as const satisfies Record<ProvisionName, true>;

export const PROVISION_NAMES = Object.keys(provisionNameSet) as readonly ProvisionName[];
