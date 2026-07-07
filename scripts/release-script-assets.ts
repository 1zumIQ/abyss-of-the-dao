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
  const args = parseArgs(process.argv.slice(2));
  await runPnpm(['build:data']);
  await runPnpm([
    'build:script',
    '--channel',
    args.channel,
    '--asset-origin',
    args.assetOrigin,
    '--app-origin',
    args.appOrigin ?? '',
  ]);
  const publishArgs = ['publish:script', '--channel', args.channel, '--asset-origin', args.assetOrigin];
  if (args.appOrigin) {
    publishArgs.push('--app-origin', args.appOrigin);
  }
  if (args.allowDirty) {
    publishArgs.push('--allow-dirty');
  }
  if (args.noPurge) {
    publishArgs.push('--no-purge');
  }
  await runPnpm(publishArgs);
}

async function runPnpm(args: string[]): Promise<void> {
  await execFileAsync('pnpm', args, {
    cwd: root,
  });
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
