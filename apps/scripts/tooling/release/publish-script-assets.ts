import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseCliOptions } from '@daoyuan/cli/parse';
import pc from 'picocolors';
import {
  decodeTermIndexJson,
  encodeTermIndex,
  type TermIndex,
  type TermRecord,
} from '@daoyuan/content/terms/index';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  getScriptOutputPaths,
} from '../build/build-script-assets';
import { loadScriptsToolingEnv } from '../env/load-env';
import { ScriptPublishError, ScriptPublishProgress } from './script-publish-outcome';
import {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  createScriptReleaseManifest,
  decodeScriptReleaseManifestJson,
  serializeScriptReleaseManifest,
  type ScriptChannel,
  type ScriptReleaseManifest,
} from './script-release-manifest';
import {
  assertCloudflarePurgeSucceeded,
  createCloudflarePurgePrefix,
  verifyPublishedLatestPackage,
  type VerifyPublishedLatestPackage,
} from '../cdn/script-cdn-delivery';
import { readWranglerAuthToken } from '../cdn/script-cloudflare-auth';
import { assertTermWidgetLoaderVariant } from '../build/script-loader-variant';

export { LATEST_CACHE_CONTROL, RELEASE_CACHE_CONTROL };

const execFileAsync = promisify(execFile);
const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const root = path.resolve(scriptsAppRoot, '../..');
const DEFAULT_BUCKET = 'daoyuan';
const WRANGLER_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

type ScriptUpload = {
  key: string;
  bytes: Buffer;
  contentType: 'application/javascript; charset=utf-8' | 'application/json; charset=utf-8';
  cacheControl: typeof LATEST_CACHE_CONTROL | typeof RELEASE_CACHE_CONTROL;
};

type PublishScriptArgs = {
  channel: ScriptChannel;
  appOrigin?: string;
  assetOrigin: string;
  bucket: string;
  zoneId?: string;
  releaseId?: string;
  gitSha?: string;
  allowDirty: boolean;
  promote?: string;
  dryRun: boolean;
};

type PublishScriptAssetsOptions = Partial<PublishScriptArgs> & {
  outputRoot?: string;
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

type LocalPackageFile = {
  relativePath: string;
  bytes: Buffer;
  contentType: ScriptUpload['contentType'];
};

export function parsePublishScriptArgs(argv: string[]): PublishScriptArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }
  const options = parseCliOptions({
    name: 'publish-script-assets',
    args: argv,
    options: [
      '--channel <channel>',
      '--app-origin <appOrigin>',
      '--asset-origin <assetOrigin>',
      '--bucket <bucket>',
      '--zone-id <zoneId>',
      '--release-id <releaseId>',
      '--git-sha <gitSha>',
      '--promote <promote>',
      '--allow-dirty',
      '--dry-run',
    ],
    unknownError: 'Unknown argument: %s',
  });
  const args: PublishScriptArgs = {
    channel: parseChannel(requiredChannel(options.channel)),
    assetOrigin: stringValue(options.assetOrigin, DEFAULT_SCRIPT_CDN_ORIGIN)!,
    bucket: stringValue(options.bucket, DEFAULT_BUCKET)!,
    zoneId: stringValue(options.zoneId, process.env.CLOUDFLARE_ZONE_ID),
    allowDirty: options.allowDirty === true,
    dryRun: options.dryRun === true,
  };
  const appOrigin = stringValue(options.appOrigin, undefined);
  if (appOrigin !== undefined) args.appOrigin = appOrigin;
  const releaseId = stringValue(options.releaseId, undefined);
  if (releaseId !== undefined) args.releaseId = releaseId;
  const gitSha = stringValue(options.gitSha, undefined);
  if (gitSha !== undefined) args.gitSha = gitSha;
  const promote = stringValue(options.promote, undefined);
  if (promote !== undefined) args.promote = promote;

  if (args.channel === 'preview' && !args.promote && !args.appOrigin) {
    throw new Error('Preview script publishing requires --app-origin');
  }

  return args;
}

export async function publishScriptAssets(options: PublishScriptAssetsOptions): Promise<void> {
  const channel = options.channel ?? 'prod';
  const bucket = options.bucket ?? DEFAULT_BUCKET;
  const assetOrigin = normalizeOrigin(options.assetOrigin ?? DEFAULT_SCRIPT_CDN_ORIGIN);
  const appOrigin = normalizeOrigin(options.appOrigin ?? (
    channel === 'prod' ? DEFAULT_SCRIPT_PROD_APP_ORIGIN : ''
  ));
  const uploadObject = options.uploadObject ?? ((upload) => defaultUploadObject(bucket, upload));
  const downloadObject = options.downloadObject ?? ((key) => defaultDownloadObject(bucket, key));
  const objectExists = options.objectExists ?? (async (key) => {
    try {
      await downloadObject(key);
      return true;
    } catch {
      return false;
    }
  });
  const purgeLatestPrefix = options.purgeLatestPrefix ?? ((purgeChannel) => (
    defaultPurgeLatestPrefix(
      purgeChannel,
      assetOrigin,
      options.zoneId ?? process.env.CLOUDFLARE_ZONE_ID,
    )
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
    const gitStatus = await (options.getGitStatus ?? defaultGitStatus)();
    if (gitStatus.trim()) {
      throw new Error('Production script publishing requires a clean Git worktree. Use --allow-dirty to bypass.');
    }
  }

  const gitSha = options.gitSha ?? await (options.getGitSha ?? defaultGitSha)();
  const releaseId = options.releaseId ?? createReleaseId(options.now?.() ?? new Date(), gitSha);
  const packageRoot = getScriptOutputPaths(options.outputRoot ?? scriptsAppRoot, channel).channelRoot;
  const files = readLocalPackageFiles(packageRoot);
  const sourceManifest = readLocalManifest(packageRoot);
  const manifest = createScriptReleaseManifest({
    channel,
    releaseId,
    gitSha,
    generatedAt: sourceManifest.generatedAt,
    assetOrigin,
    appOrigin,
    includeApplause: sourceManifest.files.applause !== undefined,
    includeWorkshop: sourceManifest.files.workshop !== undefined,
    includeWorkshopSentry: sourceManifest.files.workshopSentry !== undefined,
  });
  const filesWithManifest = replaceManifestFile(
    rewriteTermIndexFiles(files, { assetOrigin, appOrigin }),
    manifest,
  );
  assertTermWidgetLoaderVariant(channel, filesWithManifest);

  const progress = new ScriptPublishProgress(channel, releaseId);
  try {
    progress.enter('release_upload');
    await uploadReleasePackage({
      channel,
      releaseId,
      files: filesWithManifest,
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
    progress.enter('latest_upload');
    await uploadLatestPackage({
      channel,
      files: filesWithManifest,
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
      await verifyLatestPackage({ assetOrigin, channel, files: filesWithManifest });
      log(`[publish:script] verified ${assetOrigin}/scripts/${channel}/latest/`);
    }
  } catch (error) {
    throw new ScriptPublishError(progress, { cause: error });
  }

  log(`[publish:script] ${channel} latest -> ${assetOrigin}/scripts/${channel}/latest/daoyuan-term-widget.min.js`);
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
  const releasePrefix = releaseObjectPrefix(channel, releaseId);
  const manifestKey = `${releasePrefix}/manifest.json`;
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
  const relativePaths = manifestFilePaths(manifest);
  const promotedFiles: LocalPackageFile[] = [];
  const pendingUploads: Array<{ sourceKey: string; upload: ScriptUpload }> = [];
  for (const relativePath of relativePaths) {
    const sourceKey = `${releasePrefix}/${relativePath}`;
    const sourceBytes = relativePath === 'manifest.json'
      ? manifestSource
      : await downloadObject(sourceKey);
    const bytes = normalizePromotedFile(relativePath, sourceBytes, manifest);
    const upload: ScriptUpload = {
      key: latestObjectKey(channel, relativePath),
      bytes,
      contentType: contentTypeForPath(relativePath),
      cacheControl: LATEST_CACHE_CONTROL,
    };
    promotedFiles.push({
      relativePath,
      bytes,
      contentType: upload.contentType,
    });
    pendingUploads.push({ sourceKey, upload });
  }

  assertTermWidgetLoaderVariant(channel, promotedFiles);
  progress.enter('latest_upload');
  progress.latest = { completed: 0, total: pendingUploads.length };
  for (const { sourceKey, upload } of pendingUploads) {
    if (dryRun) {
      log(`[publish:script] dry run: would promote ${sourceKey} -> ${upload.key}`);
    } else {
      await progress.upload('latest', upload.key, () => uploadObject(upload));
    }
  }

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
      files: promotedFiles,
    });
    log(`[publish:script] verified ${manifest.assetOrigin}/scripts/${channel}/latest/`);
  }

  log(`[publish:script] promoted ${releaseId} to scripts/${channel}/latest`);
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
  files: LocalPackageFile[];
  uploadObject: (upload: ScriptUpload) => Promise<void>;
  dryRun: boolean;
  log: (message: string) => void;
  progress: ScriptPublishProgress;
}): Promise<void> {
  progress.release = { completed: 0, total: files.length };
  for (const file of files) {
    const upload: ScriptUpload = {
      key: `${releaseObjectPrefix(channel, releaseId)}/${file.relativePath}`,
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
  const manifestKey = `${releaseObjectPrefix(channel, releaseId)}/manifest.json`;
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
}: {
  channel: ScriptChannel;
  files: LocalPackageFile[];
  uploadObject: (upload: ScriptUpload) => Promise<void>;
  dryRun: boolean;
  log: (message: string) => void;
  progress: ScriptPublishProgress;
}): Promise<void> {
  progress.latest = { completed: 0, total: files.length };
  for (const file of files) {
    const upload: ScriptUpload = {
      key: latestObjectKey(channel, file.relativePath),
      bytes: file.bytes,
      contentType: file.contentType,
      cacheControl: LATEST_CACHE_CONTROL,
    };
    if (dryRun) {
      log(`[publish:script] dry run: would upload ${upload.key}`);
    } else {
      await progress.upload('latest', upload.key, () => uploadObject(upload));
    }
  }
}

function readLocalPackageFiles(packageRoot: string): LocalPackageFile[] {
  if (!fs.existsSync(packageRoot)) {
    throw new Error(`Script package not found: ${packageRoot}`);
  }

  const manifest = readLocalManifest(packageRoot);
  return manifestFilePaths(manifest).map((relativePath) => {
    const pathname = path.join(packageRoot, relativePath);
    return {
      relativePath,
      bytes: fs.readFileSync(pathname),
      contentType: contentTypeForPath(relativePath),
    };
  });
}

function readLocalManifest(packageRoot: string): ScriptReleaseManifest {
  const manifestPath = path.join(packageRoot, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Script package manifest not found: ${manifestPath}`);
  }
  return decodeScriptReleaseManifestJson(fs.readFileSync(manifestPath, 'utf8')).data;
}

function replaceManifestFile(files: LocalPackageFile[], manifest: ScriptReleaseManifest): LocalPackageFile[] {
  const manifestBytes = Buffer.from(serializeScriptReleaseManifest(manifest));
  return files.map((file) => (
    file.relativePath === 'manifest.json'
      ? { ...file, bytes: manifestBytes }
      : file
  ));
}

function rewriteTermIndexFiles(
  files: LocalPackageFile[],
  {
    assetOrigin,
    appOrigin,
  }: {
    assetOrigin: string;
    appOrigin: string;
  },
): LocalPackageFile[] {
  return files.map((file) => (
    isTermIndexFile(file.relativePath)
      ? {
        ...file,
        bytes: Buffer.from(rewriteTermIndexJson(file.bytes.toString('utf8'), { assetOrigin, appOrigin })),
      }
      : file
  ));
}

function isTermIndexFile(relativePath: string): boolean {
  return relativePath.startsWith('term-index/') && relativePath.endsWith('.json');
}

function normalizePromotedFile(
  relativePath: string,
  sourceBytes: Buffer,
  manifest: ScriptReleaseManifest,
): Buffer {
  if (relativePath === 'manifest.json') {
    return Buffer.from(serializeScriptReleaseManifest(manifest));
  }
  if (isTermIndexFile(relativePath)) {
    return Buffer.from(normalizeTermIndexJson(sourceBytes.toString('utf8')));
  }
  return sourceBytes;
}

function rewriteTermIndexJson(
  source: string,
  {
    assetOrigin,
    appOrigin,
  }: {
    assetOrigin: string;
    appOrigin: string;
  },
): string {
  const termIndex = decodeTermIndexJson(source).data;
  const rewritten: TermIndex = {
    ...termIndex,
    assetOrigin,
    appOrigin,
    records: termIndex.records.map((record) => rewriteTermIndexRecord(record, appOrigin)),
  };

  return serializeTermIndex(rewritten);
}

function normalizeTermIndexJson(source: string): string {
  return serializeTermIndex(decodeTermIndexJson(source).data);
}

function serializeTermIndex(index: TermIndex): string {
  return `${JSON.stringify(encodeTermIndex(index), null, 2)}\n`;
}

function rewriteTermIndexRecord(record: TermRecord, appOrigin: string): TermRecord {
  return {
    ...record,
    href: rebaseSameSiteUrl(record.href, appOrigin),
    embedHref: rebaseSameSiteUrl(record.embedHref, appOrigin),
  };
}

function rebaseSameSiteUrl(value: string, appOrigin: string): string {
  try {
    const url = new URL(value);
    const nextOrigin = new URL(appOrigin).origin;
    return `${nextOrigin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return value;
  }
}

function manifestFilePaths(manifest: ScriptReleaseManifest): string[] {
  const files = manifest.files;
  const applauseFiles = files.applause && files.applauseMin
    ? [files.applause, files.applauseMin]
    : [];
  const workshopFiles = files.workshop
    && files.workshopMin
    && files.workshopController
    && files.workshopControllerMin
    ? [
      files.workshop,
      files.workshopMin,
      files.workshopController,
      files.workshopControllerMin,
      ...(files.workshopSentry ? [files.workshopSentry] : []),
    ]
    : [];
  return [
    files.loader,
    files.loaderMin,
    files.runtime,
    files.runtimeMin,
    ...applauseFiles,
    ...workshopFiles,
    files.termIndexLatest,
    ...files.termIndexes,
    'manifest.json',
  ];
}

function releaseObjectPrefix(channel: ScriptChannel, releaseId: string): string {
  return `scripts/${channel}/releases/${releaseId}`;
}

function latestObjectKey(channel: ScriptChannel, relativePath: string): string {
  return `scripts/${channel}/latest/${relativePath}`;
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

function createReleaseId(date: Date, gitSha: string): string {
  const timestamp = date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
  return `${timestamp}-${gitSha.slice(0, 7)}`;
}

async function defaultGitStatus(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd: root });
  return stdout;
}

async function defaultGitSha(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root });
  return stdout.trim();
}

async function defaultUploadObject(bucket: string, upload: ScriptUpload): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-r2-'));
  const tmpPath = path.join(tmpDir, path.basename(upload.key));
  try {
    fs.writeFileSync(tmpPath, upload.bytes);
    await retryWranglerOperation(
      () => execWrangler([
        'r2',
        'object',
        'put',
        `${bucket}/${upload.key}`,
        '--file',
        tmpPath,
        '--content-type',
        upload.contentType,
        '--cache-control',
        upload.cacheControl,
        '--remote',
      ]),
      `upload ${upload.key}`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function defaultDownloadObject(bucket: string, key: string): Promise<Buffer> {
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
          `${bucket}/${key}`,
          '--file',
          tmpPath,
          '--remote',
        ]);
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
      console.warn(pc.yellow(
        `[publish:script] Wrangler failed to ${description}; `
        + `retrying in ${delayMs}ms (${attempt + 1}/${WRANGLER_RETRY_DELAYS_MS.length})`,
      ));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function isTransientWranglerError(error: unknown): boolean {
  const output = error as { stdout?: unknown; stderr?: unknown };
  const details = [
    error instanceof Error ? error.message : String(error),
    typeof output?.stdout === 'string' ? output.stdout : '',
    typeof output?.stderr === 'string' ? output.stderr : '',
  ].join('\n');
  return /fetch failed|connectivity issue|network error|socket hang up|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ENETUNREACH/iu
    .test(details);
}

async function defaultPurgeLatestPrefix(
  channel: ScriptChannel,
  assetOrigin: string,
  zoneId: string | undefined,
): Promise<void> {
  if (!zoneId) {
    throw new Error('CDN purge requires --zone-id or CLOUDFLARE_ZONE_ID');
  }

  const token = await readWranglerAuthToken();
  const prefix = createCloudflarePurgePrefix(assetOrigin, channel);
  const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prefixes: [prefix],
    }),
  });

  assertCloudflarePurgeSucceeded({
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    body: await response.text(),
  });
}

function execWrangler(args: string[]) {
  return execFileAsync(
    'pnpm',
    ['--filter', '@daoyuan/scripts', 'exec', 'wrangler', ...args],
    { cwd: root },
  );
}

function parseChannel(value: string): ScriptChannel {
  if (value === 'prod' || value === 'preview') {
    return value;
  }
  throw new Error(`Invalid channel: ${value}`);
}

function requiredChannel(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Script publishing requires --channel prod|preview');
  }
  return value;
}

function stringValue(
  value: unknown,
  fallback: string | undefined,
): string | undefined {
  return typeof value === 'string' ? value : fallback;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function printHelp(): void {
  console.log(`${pc.bold('Usage:')}
  pnpm publish:script --channel prod [--allow-dirty]
  pnpm publish:script --channel preview --app-origin <preview-url>
  pnpm publish:script --channel prod --promote <release-id>
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  loadScriptsToolingEnv();
  let args: PublishScriptArgs;
  try {
    args = parsePublishScriptArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof Error) {
      console.error(pc.red(`Error: ${error.message}`));
      printHelp();
      process.exitCode = 1;
      process.exit();
    }
    throw error;
  }

  publishScriptAssets(args).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
