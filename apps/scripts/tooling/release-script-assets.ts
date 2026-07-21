import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pc from 'picocolors';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
  DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN,
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  type ScriptChannel,
} from './build-script-assets';
import {
  formatReleaseIntro,
  formatReleaseStep,
  formatReleaseSummary,
} from './script-release-ui';

const execFileAsync = promisify(execFile);
const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = path.resolve(scriptsAppRoot, '../..');

type ReleaseScriptArgs = {
  channel: ScriptChannel;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin: string;
  allowDirty: boolean;
  noPurge: boolean;
};

type PendingReleaseScriptArgs = Omit<
  ReleaseScriptArgs,
  'channel' | 'canonicalOrigin' | 'appOrigin'
> & {
  channel?: ScriptChannel;
  canonicalOrigin?: string;
  appOrigin?: string;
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
  const args: PendingReleaseScriptArgs = {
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
    } else if (arg === '--canonical-origin') {
      args.canonicalOrigin = requireValue(arg, argv[++index]);
    } else if (arg.startsWith('--canonical-origin=')) {
      args.canonicalOrigin = arg.slice('--canonical-origin='.length);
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
  const channel = args.channel;
  const appOrigin = args.appOrigin ?? (channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : undefined);
  if (!appOrigin) {
    throw new Error('Preview script release requires --app-origin');
  }

  return {
    ...args,
    channel,
    canonicalOrigin: args.canonicalOrigin ?? (channel === 'prod'
      ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
      : DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN),
    appOrigin,
  };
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
  log(formatReleaseIntro({ channel: args.channel, releaseId }));
  log('');
  await runPnpmStep(runPnpm, ['build:data']);
  log(formatReleaseStep(0));
  await runPnpmStep(runPnpm, [
    'build:script',
    '--channel',
    args.channel,
    '--canonical-origin',
    args.canonicalOrigin,
    '--asset-origin',
    args.assetOrigin,
    '--app-origin',
    args.appOrigin,
    '--release-id',
    releaseId,
    '--git-sha',
    gitSha,
  ]);
  log(formatReleaseStep(1));
  const publishArgs = [
    'publish:script',
    '--channel',
    args.channel,
    '--asset-origin',
    args.assetOrigin,
  ];
  publishArgs.push('--app-origin', args.appOrigin);
  publishArgs.push('--release-id', releaseId, '--git-sha', gitSha);
  if (args.channel === 'prod' || args.allowDirty) {
    publishArgs.push('--allow-dirty');
  }
  if (args.noPurge) {
    publishArgs.push('--no-purge');
  }
  await runPnpmStep(runPnpm, publishArgs);
  log(formatReleaseStep(2));
  log('');
  log(formatReleaseSummary({
    channel: args.channel,
    releaseId,
    appOrigin: args.appOrigin,
    assetOrigin: args.assetOrigin,
    purge: !args.noPurge,
  }));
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
  const stderr = result?.stderr;
  if (stderr) {
    process.stderr.write(stderr);
  }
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

function createReleaseId(date: Date, gitSha: string): string {
  const timestamp = date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
  return `${timestamp}-${gitSha.slice(0, 7)}`;
}

function printHelp(): void {
  console.log(`${pc.bold('Usage:')}
  pnpm release:script:prod
  pnpm release:script:preview --app-origin <preview-url> [--canonical-origin <url>]
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
