import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pc from 'picocolors';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  type ScriptChannel,
} from './build-script-assets';

const execFileAsync = promisify(execFile);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type ReleaseScriptArgs = {
  channel: ScriptChannel;
  appOrigin?: string;
  assetOrigin: string;
  allowDirty: boolean;
  noPurge: boolean;
};

type ReleaseScriptSummary = ReleaseScriptArgs & {
  releaseId: string;
};

type RunPnpmResult = {
  stdout?: string;
  stderr?: string;
};

export type ReleaseScriptAssetsOptions = {
  argv?: string[];
  runPnpm?: (args: string[]) => Promise<RunPnpmResult | void>;
  getGitStatus?: () => Promise<string>;
  getGitSha?: () => Promise<string>;
  now?: () => Date;
  log?: (message: string) => void;
};

function parseArgs(argv: string[]): ReleaseScriptArgs {
  const args: ReleaseScriptArgs = {
    channel: undefined as unknown as ScriptChannel,
    assetOrigin: DEFAULT_SCRIPT_CDN_ORIGIN,
    allowDirty: false,
    noPurge: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--channel') {
      args.channel = parseChannel(requireValue(arg, argv[++index]));
    } else if (arg.startsWith('--channel=')) {
      args.channel = parseChannel(arg.slice('--channel='.length));
    } else if (arg === '--app-origin') {
      args.appOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--app-origin=')) {
      args.appOrigin = arg.slice('--app-origin='.length);
    } else if (arg === '--asset-origin') {
      args.assetOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--asset-origin=')) {
      args.assetOrigin = arg.slice('--asset-origin='.length);
    } else if (arg === '--allow-dirty') {
      args.allowDirty = true;
    } else if (arg === '--no-purge') {
      args.noPurge = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!args.channel) {
    throw new Error('Script release requires --channel prod|preview');
  }
  if (args.channel === 'preview' && !args.appOrigin) {
    throw new Error('Preview script release requires --app-origin');
  }
  if (args.channel === 'prod') {
    args.appOrigin ??= DEFAULT_SCRIPT_PROD_APP_ORIGIN;
  }

  return args;
}

async function main(): Promise<void> {
  await releaseScriptAssets();
}

export async function releaseScriptAssets({
  argv = process.argv.slice(2),
  runPnpm = runPnpmCommand,
  getGitStatus = defaultGitStatus,
  getGitSha = defaultGitSha,
  now = () => new Date(),
  log = console.log,
}: ReleaseScriptAssetsOptions = {}): Promise<void> {
  const args = parseArgs(argv);
  if (args.channel === 'prod' && !args.allowDirty) {
    const gitStatus = await getGitStatus();
    if (gitStatus.trim()) {
      throw new Error(
        'Production script release requires a clean Git worktree before building. Use --allow-dirty to bypass.',
      );
    }
  }

  const gitSha = (await getGitSha()).trim();
  const releaseId = createReleaseId(now(), gitSha);
  await runPnpmStep(runPnpm, ['build:data']);
  await runPnpmStep(runPnpm, [
    'build:script',
    '--channel',
    args.channel,
    '--asset-origin',
    args.assetOrigin,
    '--app-origin',
    args.appOrigin ?? '',
    '--release-id',
    releaseId,
    '--git-sha',
    gitSha,
  ]);
  const publishArgs = [
    'publish:script',
    '--channel',
    args.channel,
    '--asset-origin',
    args.assetOrigin,
  ];
  if (args.appOrigin) {
    publishArgs.push('--app-origin', args.appOrigin);
  }
  publishArgs.push('--release-id', releaseId, '--git-sha', gitSha);
  if (args.channel === 'prod' || args.allowDirty) {
    publishArgs.push('--allow-dirty');
  }
  if (args.noPurge) {
    publishArgs.push('--no-purge');
  }
  await runPnpmStep(runPnpm, publishArgs);
  logReleaseSummary({ ...args, releaseId }, log);
}

async function runPnpmCommand(args: string[]): Promise<RunPnpmResult> {
  return execFileAsync('pnpm', args, {
    cwd: root,
  });
}

async function defaultGitSha(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root });
  return stdout.trim();
}

async function defaultGitStatus(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd: root });
  return stdout;
}

async function runPnpmStep(
  runPnpm: (args: string[]) => Promise<RunPnpmResult | void>,
  args: string[],
): Promise<void> {
  const result = await runPnpm(args);
  const stdout = result?.stdout;
  const stderr = result?.stderr;
  if (stdout) {
    process.stdout.write(stdout);
  }
  if (stderr) {
    process.stderr.write(stderr);
  }
}

function logReleaseSummary(args: ReleaseScriptSummary, log: (message: string) => void): void {
  const assetOrigin = normalizeOrigin(args.assetOrigin);
  const appOrigin = args.appOrigin ? normalizeOrigin(args.appOrigin) : '';
  const currentPrefix = `${assetOrigin}/scripts/${args.channel}/releases/${args.releaseId}`;
  const latestPrefix = `${assetOrigin}/scripts/${args.channel}/latest`;
  log('[release:script] completed');
  log(`[release:script] channel: ${args.channel}`);
  log(`[release:script] version: ${args.releaseId}`);
  log(`[release:script] app origin: ${appOrigin}`);
  log(`[release:script] asset origin: ${assetOrigin}`);
  log(`[release:script] current import: ${currentPrefix}/daoyuan-term-widget.min.js`);
  log(`[release:script] current term index: ${currentPrefix}/term-index/latest.json`);
  log(`[release:script] latest import: ${latestPrefix}/daoyuan-term-widget.min.js`);
  log(`[release:script] latest term index: ${latestPrefix}/term-index/latest.json`);
  log(`[release:script] purge: ${args.noPurge ? 'skipped' : 'completed'}`);
}

function parseChannel(value: string): ScriptChannel {
  if (value === 'prod' || value === 'preview') {
    return value;
  }
  throw new Error(`Invalid channel: ${value}`);
}

function requireValue(flag: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function createReleaseId(date: Date, gitSha: string): string {
  const timestamp = date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
  return `${timestamp}-${gitSha.slice(0, 7)}`;
}

function printHelp(): void {
  console.log(`${pc.bold('Usage:')}
  pnpm release:script:prod
  pnpm release:script:preview --app-origin <preview-url>
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
