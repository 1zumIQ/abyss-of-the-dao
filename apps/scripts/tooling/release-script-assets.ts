import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parseCliOptions } from '@daoyuan/cli/parse';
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

function requiredChannel(value: unknown): ScriptChannel {
  if (typeof value !== 'string') {
    throw new Error('Script release requires --channel prod|preview');
  }
  return parseChannel(value);
}

function stringValue(
  value: unknown,
  fallback: string | undefined,
): string | undefined {
  return typeof value === 'string' ? value : fallback;
}

function parseArgs(argv: string[]): ReleaseScriptArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }
  const options = parseCliOptions({
    name: 'release-script-assets',
    args: argv,
    options: [
      '--channel <channel>',
      '--canonical-origin <canonicalOrigin>',
      '--app-origin <appOrigin>',
      '--asset-origin <assetOrigin>',
      '--allow-dirty',
    ],
    unknownError: 'Unknown argument: %s',
  });
  const channel = requiredChannel(options.channel);
  const canonicalOrigin = stringValue(
    options.canonicalOrigin,
    channel === 'prod'
      ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
      : DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN,
  );
  const appOrigin = stringValue(options.appOrigin, channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : undefined);
  if (!appOrigin) {
    throw new Error('Preview script release requires --app-origin');
  }

  return {
    channel,
    canonicalOrigin: canonicalOrigin!,
    assetOrigin: stringValue(options.assetOrigin, DEFAULT_SCRIPT_CDN_ORIGIN)!,
    appOrigin,
    allowDirty: options.allowDirty === true,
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
  await runPnpmStep(runPnpm, publishArgs);
  log(formatReleaseStep(2));
  log('');
  log(formatReleaseSummary({
    channel: args.channel,
    releaseId,
    appOrigin: args.appOrigin,
    assetOrigin: args.assetOrigin,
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
