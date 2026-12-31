import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { CLOUDFLARE_API_URL } from '@daoyuan/cli/cloudflare-api';
import { readWranglerAuthToken } from '@daoyuan/cloudflare-waf/waf-client';
import {
  termIndexCodec,
  type TermIndex,
  type TermRecord,
} from '@daoyuan/content/terms/index';
import {
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  getScriptOutputPaths,
} from '../build/build-script-assets';
import { ScriptPublishError, ScriptPublishProgress } from './script-publish-outcome';
import {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  SCRIPT_BUNDLES,
  SCRIPT_MANIFEST_FILE,
  createScriptReleaseId,
  decodeScriptReleaseManifestJson,
  scriptLatestPrefix,
  scriptPackagePaths,
  scriptReleasePrefix,
  serializeScriptReleaseManifest,
  serializeTermIndex,
  trimScriptOrigin,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from './script-release-manifest';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
  assertCloudflarePurgeSucceeded,
  createCloudflarePurgePrefix,
  verifyPublishedLatestPackage,
  type VerifyPublishedLatestPackage,
} from '../cdn/script-cdn-delivery';
import { REGION_MARKER_KEY, REGION_MARKER_CACHE_CONTROL } from '../cdn/script-cdn-region-rules';
import { assertTermWidgetLoaderVariant } from '../build/script-loader-variant';

const execFileAsync = promisify(execFile);
const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const root = path.resolve(scriptsAppRoot, '../..');
const BUCKET = 'daoyuan';
const WRANGLER_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

type ScriptUpload = {
  key: string;
  bytes: Buffer;
  contentType: 'application/javascript; charset=utf-8' | 'application/json; charset=utf-8';
  cacheControl: typeof LATEST_CACHE_CONTROL | typeof RELEASE_CACHE_CONTROL | typeof REGION_MARKER_CACHE_CONTROL;
};

type PublishScriptArgs = {
  channel: ScriptChannel;
  appOrigin?: string;
  assetOrigin: string;
  releaseId?: string;
  gitSha?: string;
  allowDirty: boolean;
  promote?: string;
  dryRun: boolean;
};

export type PublishScriptAssetsOptions = Partial<PublishScriptArgs> & {
  outputRoot?: string;
  /** Environment for Git, Wrangler and the CDN purge; defaults to `process.env`. */
  environment?: Readonly<Record<string, string | undefined>>;
  getGitStatus?: () => Promise<string>;
  getGitSha?: () => Promise<string>;
  uploadObject?: (upload: ScriptUpload) => Promise<void>;
  downloadObject?: (key: string) => Promise<Buffer>;
  objectExists?: (key: string) => Promise<boolean>;
  purgeLatestPrefix?: (channel: ScriptChannel) => Promise<void>;
  verifyLatestPackage?: VerifyPublishedLatestPackage;
  now?: () => Date;
  log?: (message: string) => void;
};

type PackageFile = {
  relativePath: string;
  bytes: Buffer;
  contentType: ScriptUpload['contentType'];
};

export async function publishScriptAssets(options: PublishScriptAssetsOptions): Promise<void> {
  const channel = options.channel ?? 'prod';
  const environment = options.environment ?? process.env;
  const assetOrigin = trimScriptOrigin(options.assetOrigin ?? DEFAULT_SCRIPT_CDN_ORIGIN);
  const appOrigin = trimScriptOrigin(options.appOrigin ?? (
    channel === 'prod' ? DEFAULT_SCRIPT_PROD_APP_ORIGIN : ''
  ));
  const uploadObject = options.uploadObject ?? ((upload) => defaultUploadObject(upload, environment));
  const downloadObject = options.downloadObject ?? ((key) => defaultDownloadObject(key, environment));
  const objectExists = options.objectExists ?? (async (key) => {
    try {
      await downloadObject(key);
      return true;
    } catch (error) {
      if (isMissingObjectError(error)) return false;
      throw error;
    }
  });
  const purgeLatestPrefix = options.purgeLatestPrefix ?? ((purgeChannel) => (
    defaultPurgeLatestPrefix(purgeChannel, assetOrigin, environment)
  ));
  const verifyLatestPackage = options.verifyLatestPackage ?? verifyPublishedLatestPackage;
  const log = options.log ?? ((message) => console.log(message));
  const dryRun = options.dryRun ?? false;

  if (options.promote) {
    const progress = new ScriptPublishProgress(channel, options.promote);
    try {
      await promoteRelease({
        channel,
        releaseId: options.promote,
        uploadObject,
        downloadObject,
        objectExists,
        purgeLatestPrefix,
        verifyLatestPackage,
        dryRun,
        log,
        progress,
      });
    } catch (error) {
      throw new ScriptPublishError(progress, { cause: error });
    }
    return;
  }

  if (channel === 'preview' && !appOrigin) {
    throw new Error('Preview script publishing requires --app-origin');
  }

  if (channel === 'prod' && !options.allowDirty) {
    const gitStatus = await (options.getGitStatus ?? (() => defaultGitStatus(environment)))();
    if (gitStatus.trim()) {
      throw new Error('Production script publishing requires a clean Git worktree. Use --allow-dirty to bypass.');
    }
  }

  const gitSha = options.gitSha ?? await (options.getGitSha ?? (() => defaultGitSha(environment)))();
  const releaseId = options.releaseId ?? createScriptReleaseId(options.now?.() ?? new Date(), gitSha);
  const packageRoot = getScriptOutputPaths(options.outputRoot ?? scriptsAppRoot, channel).channelRoot;
  // The package may be older than this checkout, so its own manifest names the
  // files; publishing sets only the release identity and origins.
  const manifest: ScriptReleaseManifest = {
    ...readLocalManifest(packageRoot, channel), releaseId, gitSha, assetOrigin, appOrigin,
  };
  const files = await readPackageFiles(
    manifest,
    async (relativePath) => fs.readFileSync(path.join(packageRoot, relativePath)),
    (index) => rebaseTermIndex(index, { assetOrigin, appOrigin }),
  );
  assertTermWidgetLoaderVariant(channel, files);

  const progress = new ScriptPublishProgress(channel, releaseId);
  try {
    progress.enter('release_upload');
    await uploadReleasePackage({
      channel,
      releaseId,
      files,
      uploadObject,
      dryRun,
      log,
      progress,
    });
    progress.enter('release_verify');
    await verifyReleaseManifest({
      channel,
      releaseId,
      objectExists,
      dryRun,
      log,
    });
    await uploadLatestPackage({
      channel,
      files,
      uploadObject,
      dryRun,
      log,
      progress,
    });

    if (dryRun) {
      log(`[publish:script] dry run: would purge ${channel} latest prefix`);
      log(`[publish:script] dry run: would verify ${channel} latest from ${assetOrigin}`);
    } else {
      progress.enter('cdn_purge');
      await purgeLatestPrefix(channel);
      progress.enter('latest_verify');
      await verifyLatestPackage({ assetOrigin, channel, files });
      log(`[publish:script] verified ${assetOrigin}/${scriptLatestPrefix(channel)}/`);
    }
  } catch (error) {
    throw new ScriptPublishError(progress, { cause: error });
  }

  log(`[publish:script] ${channel} latest -> ${assetOrigin}/${scriptLatestPrefix(channel)}/${SCRIPT_BUNDLES.loaderMin}`);
}

async function promoteRelease({
  channel,
  releaseId,
  uploadObject,
  downloadObject,
  objectExists,
  purgeLatestPrefix,
  verifyLatestPackage,
  dryRun,
  log,
  progress,
}: {
  channel: ScriptChannel;
  releaseId: string;
  uploadObject: (upload: ScriptUpload) => Promise<void>;
  downloadObject: (key: string) => Promise<Buffer>;
  objectExists: (key: string) => Promise<boolean>;
  purgeLatestPrefix: (channel: ScriptChannel) => Promise<void>;
  verifyLatestPackage: VerifyPublishedLatestPackage;
  dryRun: boolean;
  log: (message: string) => void;
  progress: ScriptPublishProgress;
}): Promise<void> {
  progress.enter('promote_read');
  const releasePrefix = scriptReleasePrefix(channel, releaseId);
  const manifestKey = `${releasePrefix}/${SCRIPT_MANIFEST_FILE}`;
  if (!await objectExists(manifestKey)) {
    throw new Error(`Release manifest not found: ${manifestKey}`);
  }

  const manifestSource = await downloadObject(manifestKey);
  const manifest = decodeScriptReleaseManifestJson(manifestSource.toString('utf8')).data;
  if (manifest.channel !== channel || manifest.releaseId !== releaseId) {
    throw new Error(
      `Release manifest identity mismatch: expected ${channel}/${releaseId}, received ${manifest.channel}/${manifest.releaseId}`,
    );
  }
  const files = await readPackageFiles(manifest, (relativePath) => downloadObject(`${releasePrefix}/${relativePath}`));
  assertTermWidgetLoaderVariant(channel, files);
  await uploadLatestPackage({
    channel, files, uploadObject, dryRun, log, progress, promotedFrom: releasePrefix,
  });

  if (dryRun) {
    log(`[publish:script] dry run: would purge ${channel} latest prefix`);
    log(`[publish:script] dry run: would verify ${channel} latest from ${manifest.assetOrigin}`);
  } else {
    progress.enter('cdn_purge');
    await purgeLatestPrefix(channel);
    progress.enter('latest_verify');
    await verifyLatestPackage({
      assetOrigin: manifest.assetOrigin,
      channel,
      files,
    });
    log(`[publish:script] verified ${manifest.assetOrigin}/${scriptLatestPrefix(channel)}/`);
  }

  log(`[publish:script] promoted ${releaseId} to ${scriptLatestPrefix(channel)}`);
}

async function uploadReleasePackage({
  channel,
  releaseId,
  files,
  uploadObject,
  dryRun,
  log,
  progress,
}: {
  channel: ScriptChannel;
  releaseId: string;
  files: PackageFile[];
  uploadObject: (upload: ScriptUpload) => Promise<void>;
  dryRun: boolean;
  log: (message: string) => void;
  progress: ScriptPublishProgress;
}): Promise<void> {
  progress.release = { completed: 0, total: files.length };
  for (const file of files) {
    const upload: ScriptUpload = {
      key: `${scriptReleasePrefix(channel, releaseId)}/${file.relativePath}`,
      bytes: file.bytes,
      contentType: file.contentType,
      cacheControl: RELEASE_CACHE_CONTROL,
    };
    if (dryRun) {
      log(`[publish:script] dry run: would upload ${upload.key}`);
    } else {
      await progress.upload('release', upload.key, () => uploadObject(upload));
    }
  }
}

async function verifyReleaseManifest({
  channel,
  releaseId,
  objectExists,
  dryRun,
  log,
}: {
  channel: ScriptChannel;
  releaseId: string;
  objectExists: (key: string) => Promise<boolean>;
  dryRun: boolean;
  log: (message: string) => void;
}): Promise<void> {
  const manifestKey = `${scriptReleasePrefix(channel, releaseId)}/${SCRIPT_MANIFEST_FILE}`;
  if (dryRun) {
    log(`[publish:script] dry run: would verify ${manifestKey}`);
    return;
  }
  if (!await objectExists(manifestKey)) {
    throw new Error(`Uploaded release manifest was not found: ${manifestKey}`);
  }
}

async function uploadLatestPackage({
  channel,
  files,
  uploadObject,
  dryRun,
  log,
  progress,
  promotedFrom,
}: {
  channel: ScriptChannel;
  files: PackageFile[];
  uploadObject: (upload: ScriptUpload) => Promise<void>;
  dryRun: boolean;
  log: (message: string) => void;
  progress: ScriptPublishProgress;
  promotedFrom?: string;
}): Promise<void> {
  // This channel-independent object must exist before a new latest client can probe it.
  progress.enter('policy_upload');
  if (dryRun) {
    log(`[publish:script] dry run: would upload ${REGION_MARKER_KEY}`);
  } else {
    progress.pendingKey = REGION_MARKER_KEY;
    await uploadObject({
      key: REGION_MARKER_KEY,
      bytes: Buffer.from('{}\n'),
      contentType: 'application/json; charset=utf-8',
      cacheControl: REGION_MARKER_CACHE_CONTROL,
    });
  }
  progress.enter('latest_upload');
  progress.latest = { completed: 0, total: files.length };
  for (const file of files) {
    const upload: ScriptUpload = {
      key: `${scriptLatestPrefix(channel)}/${file.relativePath}`,
      bytes: file.bytes,
      contentType: file.contentType,
      cacheControl: LATEST_CACHE_CONTROL,
    };
    if (dryRun) {
      log(promotedFrom
        ? `[publish:script] dry run: would promote ${promotedFrom}/${file.relativePath} -> ${upload.key}`
        : `[publish:script] dry run: would upload ${upload.key}`);
    } else {
      await progress.upload('latest', upload.key, () => uploadObject(upload));
    }
  }
}

/** The manifest a package was built with. */
function readLocalManifest(packageRoot: string, channel: ScriptChannel): ScriptReleaseManifest {
  if (!fs.existsSync(packageRoot)) {
    throw new Error(`Script package not found: ${packageRoot}`);
  }
  const manifestPath = path.join(packageRoot, SCRIPT_MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Script package manifest not found: ${manifestPath}`);
  }
  const manifest = decodeScriptReleaseManifestJson(fs.readFileSync(manifestPath, 'utf8')).data;
  if (manifest.channel !== channel) {
    throw new Error(`Script package channel mismatch: expected ${channel}, received ${manifest.channel}`);
  }
  return manifest;
}

/**
 * The files a manifest names, in upload order, ending with that manifest. A
 * file that is missing, or a term index holding another version than its path
 * names, fails before anything is uploaded.
 */
async function readPackageFiles(
  manifest: ScriptReleaseManifest,
  read: (relativePath: string) => Promise<Buffer>,
  rewriteTermIndex: (index: TermIndex) => TermIndex = (index) => index,
): Promise<PackageFile[]> {
  const files: PackageFile[] = [];
  for (const relativePath of scriptPackagePaths(manifest)) {
    const contentType = contentTypeForPath(relativePath);
    if (relativePath === SCRIPT_MANIFEST_FILE) {
      files.push({ relativePath, contentType, bytes: Buffer.from(serializeScriptReleaseManifest(manifest)) });
      continue;
    }
    const source = await read(relativePath);
    const bytes = isTermIndexFile(relativePath)
      ? Buffer.from(serializeTermIndex(rewriteTermIndex(decodePackageTermIndex(relativePath, source, manifest))))
      : source;
    files.push({ relativePath, contentType, bytes });
  }
  return files;
}

function isTermIndexFile(relativePath: string): boolean {
  return relativePath.startsWith('term-index/') && relativePath.endsWith('.json');
}

function decodePackageTermIndex(relativePath: string, source: Buffer, manifest: ScriptReleaseManifest): TermIndex {
  const index = termIndexCodec.decodeJson(source.toString('utf8')).data;
  const expected = relativePath === manifest.files.termIndexLatest
    ? manifest.sourceVersion
    : path.posix.basename(relativePath, '.json');
  if (index.sourceVersion !== expected) {
    throw new Error(`Script package term index mismatch: ${relativePath} holds ${index.sourceVersion}, its manifest expects ${expected}`);
  }
  return index;
}

function rebaseTermIndex(
  index: TermIndex,
  { assetOrigin, appOrigin }: Pick<ScriptReleaseManifest, 'assetOrigin' | 'appOrigin'>,
): TermIndex {
  return {
    ...index,
    assetOrigin,
    appOrigin,
    records: index.records.map((record) => rewriteTermIndexRecord(record, appOrigin)),
  };
}

function rewriteTermIndexRecord(record: TermRecord, appOrigin: string): TermRecord {
  return {
    ...record,
    href: rebaseSameSiteUrl(record.href, appOrigin),
    embedHref: rebaseSameSiteUrl(record.embedHref, appOrigin),
  };
}

function rebaseSameSiteUrl(value: string, appOrigin: string): string {
  const url = new URL(value);
  return `${new URL(appOrigin).origin}${url.pathname}${url.search}${url.hash}`;
}

function contentTypeForPath(relativePath: string): ScriptUpload['contentType'] {
  if (relativePath.endsWith('.js')) {
    return 'application/javascript; charset=utf-8';
  }
  if (relativePath.endsWith('.json')) {
    return 'application/json; charset=utf-8';
  }
  throw new Error(`Unsupported script package file: ${relativePath}`);
}

type Environment = Readonly<Record<string, string | undefined>>;

async function defaultGitStatus(environment: Environment): Promise<string> {
  const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd: root, env: { ...environment } as NodeJS.ProcessEnv });
  return stdout;
}

async function defaultGitSha(environment: Environment): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root, env: { ...environment } as NodeJS.ProcessEnv });
  return stdout.trim();
}

async function defaultUploadObject(upload: ScriptUpload, environment: Environment): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-r2-'));
  const tmpPath = path.join(tmpDir, path.basename(upload.key));
  try {
    fs.writeFileSync(tmpPath, upload.bytes);
    await retryWranglerOperation(
      () => execWrangler([
        'r2',
        'object',
        'put',
        `${BUCKET}/${upload.key}`,
        '--file',
        tmpPath,
        '--content-type',
        upload.contentType,
        '--cache-control',
        upload.cacheControl,
        '--remote',
      ], environment),
      `upload ${upload.key}`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function defaultDownloadObject(key: string, environment: Environment): Promise<Buffer> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-r2-'));
  const tmpPath = path.join(tmpDir, path.basename(key));
  try {
    await retryWranglerOperation(
      () => {
        fs.rmSync(tmpPath, { force: true });
        return execWrangler([
          'r2',
          'object',
          'get',
          `${BUCKET}/${key}`,
          '--file',
          tmpPath,
          '--remote',
        ], environment);
      },
      `download ${key}`,
    );
    return fs.readFileSync(tmpPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function retryWranglerOperation<T>(
  operation: () => Promise<T>,
  description: string,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= WRANGLER_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const delayMs = WRANGLER_RETRY_DELAYS_MS[attempt];
      if (delayMs === undefined || !isTransientWranglerError(error)) break;
      console.warn(
        `[publish:script] Wrangler failed to ${description}; `
        + `retrying in ${delayMs}ms (${attempt + 1}/${WRANGLER_RETRY_DELAYS_MS.length})`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function wranglerErrorDetails(error: unknown): string {
  const output = error as { stdout?: unknown; stderr?: unknown };
  return [
    error instanceof Error ? error.message : String(error),
    typeof output?.stdout === 'string' ? output.stdout : '',
    typeof output?.stderr === 'string' ? output.stderr : '',
  ].join('\n');
}

function isTransientWranglerError(error: unknown): boolean {
  return /fetch failed|connectivity issue|network error|socket hang up|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ENETUNREACH/iu
    .test(wranglerErrorDetails(error));
}

/** What `wrangler r2 object get` says for a missing key. Any other failure leaves its existence unknown. */
function isMissingObjectError(error: unknown): boolean {
  return /the specified key does not exist/iu.test(wranglerErrorDetails(error));
}

async function defaultPurgeLatestPrefix(
  channel: ScriptChannel,
  assetOrigin: string,
  environment: Environment,
): Promise<void> {
  const zoneId = environment.CLOUDFLARE_ZONE_ID;
  if (!zoneId) {
    throw new Error('CDN purge requires CLOUDFLARE_ZONE_ID');
  }

  const token = await readWranglerAuthToken('@daoyuan/scripts', environment);
  const prefix = createCloudflarePurgePrefix(assetOrigin, channel);
  const response = await fetch(`${CLOUDFLARE_API_URL}/zones/${zoneId}/purge_cache`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prefixes: [prefix],
    }),
    // A stalled answer leaves the purge unconfirmed, which the release reports.
    signal: AbortSignal.timeout(30_000),
  });

  await assertCloudflarePurgeSucceeded(response);
}

function execWrangler(args: string[], environment: Environment) {
  return execFileAsync(
    'pnpm',
    ['--filter', '@daoyuan/scripts', 'exec', 'wrangler', ...args],
    { cwd: root, env: { ...environment } as NodeJS.ProcessEnv },
  );
}
