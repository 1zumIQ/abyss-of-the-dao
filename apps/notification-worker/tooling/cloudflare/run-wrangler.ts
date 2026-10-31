import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { parse as parseDotenv } from 'dotenv';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');

const deploymentTargetSchema = z.enum(['preview', 'production']);
const actionSchema = z.enum(['check', 'deploy']);
// Standard Base64 of exactly 32 bytes always has 43 characters and one padding mark.
const sessionSecretSchema = z.string().regex(/^[A-Za-z0-9+/]{43}=$/u);

const deploymentInputSchema = z.strictObject({
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/u),
  DAOYUAN_ENVIRONMENT: deploymentTargetSchema,
  DAOYUAN_AUTH_SESSION_SECRET: sessionSecretSchema,
});

type DeploymentTarget = z.infer<typeof deploymentTargetSchema>;
type DeploymentAction = z.infer<typeof actionSchema>;
type DeploymentInput = z.infer<typeof deploymentInputSchema>;
type WranglerEnvironment = Record<string, unknown> & { vars?: Record<string, string> };
type WranglerConfig = WranglerEnvironment & {
  main: string;
  alias?: Record<string, string>;
  env?: Record<string, WranglerEnvironment>;
};

/** Issues name only the variable: a Zod message could otherwise quote the value. */
export function parseDeploymentInput(target: DeploymentTarget, value: unknown): DeploymentInput {
  const parsed = deploymentInputSchema.safeParse(value);
  const invalid = parsed.success
    ? parsed.data.DAOYUAN_ENVIRONMENT === target ? [] : ['DAOYUAN_ENVIRONMENT']
    : [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'input')))];
  if (!parsed.success || invalid.length > 0) {
    throw new Error(`Invalid Cloudflare deployment input:\n${invalid.map((name) => `- ${name}`).join('\n')}`);
  }
  return parsed.data;
}

function withSessionSecret(environment: WranglerEnvironment, input: DeploymentInput): WranglerEnvironment {
  return { ...environment, vars: { ...environment.vars, DAOYUAN_AUTH_SESSION_SECRET: input.DAOYUAN_AUTH_SESSION_SECRET } };
}

/** The value becomes a plaintext Worker var, as in Wiki and Workshop, without entering git. */
export function materializeWranglerConfig(
  target: DeploymentTarget,
  config: WranglerConfig,
  input: DeploymentInput,
  root = projectRoot,
): WranglerConfig {
  const { $schema: _schema, ...source } = config;
  const located: WranglerConfig = {
    ...source,
    account_id: input.CLOUDFLARE_ACCOUNT_ID,
    main: resolve(root, config.main),
    alias: Object.fromEntries(Object.entries(config.alias ?? {}).map(([name, path]) => [name, resolve(root, path)])),
  };
  if (target === 'production') return { ...located, ...withSessionSecret(located, input) };
  const preview = config.env?.preview;
  if (!preview) throw new Error('Wrangler config does not define preview.');
  return { ...located, env: { ...config.env, preview: withSessionSecret(preview, input) } };
}

export function wranglerArguments(target: DeploymentTarget, action: DeploymentAction, directory: string, root = projectRoot): string[] {
  return [
    'deploy',
    ...(action === 'check' ? ['--dry-run', '--outdir', resolve(root, 'dist')] : []),
    '--config',
    join(directory, 'wrangler.json'),
    '--cwd',
    root,
    `--env=${target === 'preview' ? 'preview' : ''}`,
  ];
}

async function readDeploymentInput(target: DeploymentTarget): Promise<DeploymentInput> {
  const inputPath = resolve(projectRoot, `.env.cloudflare.${target}`);
  await access(inputPath, constants.R_OK).catch(() => {
    throw new Error(`Missing untracked deployment input: ${inputPath}`);
  });
  return parseDeploymentInput(target, parseDotenv(await readFile(inputPath, 'utf8')));
}

async function readWranglerConfig(): Promise<WranglerConfig> {
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const config = parseJsonc(await readFile(resolve(projectRoot, 'wrangler.jsonc'), 'utf8'), errors, { allowTrailingComma: true }) as WranglerConfig;
  if (errors.length > 0 || !config || typeof config !== 'object') throw new Error('Wrangler config is invalid.');
  return config;
}

async function main(): Promise<void> {
  const target = deploymentTargetSchema.parse(process.argv[2]);
  const action = actionSchema.parse(process.argv[3]);
  const input = await readDeploymentInput(target);
  const config = materializeWranglerConfig(target, await readWranglerConfig(), input);

  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wrangler-'));
  try {
    await writeFile(join(directory, 'wrangler.json'), `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await runCommand(resolve(projectRoot, 'node_modules/.bin/wrangler'), wranglerArguments(target, action, directory), {
      cwd: projectRoot,
      // Wrangler prints plaintext vars in its binding table at the default log level.
      environment: { ...process.env, WRANGLER_LOG: 'error', WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs') },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(formatCliFailure(error, 'Cloudflare command failed.'));
    process.exitCode = 1;
  });
}
