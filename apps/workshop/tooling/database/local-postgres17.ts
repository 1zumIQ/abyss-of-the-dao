import { spawn } from 'node:child_process';

import { z } from 'zod';

export const workshopPostgres17Image =
  'postgres@sha256:a426e44bac0b759c95894d68e1a0ac03ecc20b619f498a91aae373bf06d8508d';
export const workshopPostgres17ServerVersionNumber = 170_010;

const jsonRowSchema = z.record(z.string(), z.unknown());
const containerIdSchema = z.string().regex(/^[0-9a-f]{64}$/u);
const imageIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const containerPlatformSchema = z.string().regex(
  /^[a-z0-9_-]+\/[a-z0-9_-]+$/u,
);

export type LocalProcessResult = Readonly<{
  stdout: string;
  stderr: string;
}>;

export type RunLocalProcessOptions = Readonly<{
  cwd?: string;
  input?: string;
  label: string;
}>;

export type Postgres17ReadinessEvidence = Readonly<{
  attemptCount: number;
  pidOneCommand: 'postgres';
  sqlProbe: 1;
}>;

export type LocalPostgres17ImageEvidence = Readonly<{
  reference: typeof workshopPostgres17Image;
  containerImageId: string;
  containerPlatform: string;
  pullPolicy: 'never';
  networkMode: 'none';
  publishedHostPorts: 0;
  readiness: Postgres17ReadinessEvidence;
}>;

export type LocalPostgres17Container = Readonly<{
  containerId: string;
  image: LocalPostgres17ImageEvidence;
}>;

export type Postgres17SqlPort = Readonly<{
  execute: (
    database: string,
    sql: string,
    label: string,
  ) => Promise<LocalProcessResult>;
  queryJsonRows: (
    database: string,
    query: string,
    label: string,
  ) => Promise<readonly Record<string, unknown>[]>;
}>;

function formatProcessFailure(
  label: string,
  code: number | null,
  signal: NodeJS.Signals | null,
  stdout: string,
  stderr: string,
): Error {
  const detail = [stderr.trim(), stdout.trim()]
    .filter((value) => value.length > 0)
    .join('\n')
    .slice(-8_000);
  const status = signal === null ? `exit ${code ?? 'unknown'}` : signal;
  return new Error(
    `${label} failed with ${status}${detail.length > 0 ? `:\n${detail}` : ''}`,
  );
}

export function runLocalProcess(
  command: string,
  args: readonly string[],
  options: RunLocalProcessOptions,
): Promise<LocalProcessResult> {
  return new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      rejectProcess(error);
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', rejectOnce);
    child.stdin.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') rejectOnce(error);
    });
    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolveProcess({ stdout, stderr });
        return;
      }
      rejectProcess(formatProcessFailure(
        options.label,
        code,
        signal,
        stdout,
        stderr,
      ));
    });
    child.stdin.end(options.input);
  });
}

function docker(
  args: readonly string[],
  label: string,
  input?: string,
): Promise<LocalProcessResult> {
  return runLocalProcess('docker', args, {
    ...(input === undefined ? {} : { input }),
    label,
  });
}

function psqlArgs(containerId: string, database: string): readonly string[] {
  return [
    'exec',
    '--interactive',
    containerId,
    'psql',
    '--username=postgres',
    `--dbname=${database}`,
    '--no-psqlrc',
    '--quiet',
    '--no-align',
    '--tuples-only',
    '--set=ON_ERROR_STOP=1',
  ];
}

export function executePostgres17Sql(
  containerId: string,
  database: string,
  sql: string,
  label: string,
): Promise<LocalProcessResult> {
  return docker(psqlArgs(containerId, database), label, sql);
}

export async function queryPostgres17JsonRows(
  containerId: string,
  database: string,
  query: string,
  label: string,
): Promise<readonly Record<string, unknown>[]> {
  const normalizedQuery = query.trim().replace(/;+\s*$/u, '');
  const result = await executePostgres17Sql(
    containerId,
    database,
    `select row_to_json(workshop_query_row)::text
from (
${normalizedQuery}
) as workshop_query_row;
`,
    label,
  );
  return result.stdout
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => jsonRowSchema.parse(JSON.parse(line) as unknown));
}

export function createPostgres17SqlPort(
  containerId: string,
): Postgres17SqlPort {
  return Object.freeze({
    execute: (database, sql, label) =>
      executePostgres17Sql(containerId, database, sql, label),
    queryJsonRows: (database, query, label) =>
      queryPostgres17JsonRows(containerId, database, query, label),
  });
}

export function createPostgres17Database(
  containerId: string,
  database: string,
): Promise<LocalProcessResult> {
  return docker(
    [
      'exec',
      containerId,
      'createdb',
      '--username=postgres',
      database,
    ],
    `${database} creation`,
  );
}

async function waitForPostgres17(
  containerId: string,
): Promise<Postgres17ReadinessEvidence> {
  let lastReadinessError: unknown;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const pidOne = await docker(
        ['exec', containerId, 'cat', '/proc/1/comm'],
        'PostgreSQL PID 1 readiness check',
      );
      if (pidOne.stdout.trim() !== 'postgres') {
        throw new Error('PostgreSQL PID 1 has not execed the final server');
      }
      await docker(
        [
          'exec',
          containerId,
          'pg_isready',
          '--username=postgres',
          '--dbname=postgres',
          '--quiet',
        ],
        'PostgreSQL readiness check',
      );
      const probe = await executePostgres17Sql(
        containerId,
        'postgres',
        'select 1;\n',
        'PostgreSQL SQL readiness check',
      );
      if (probe.stdout.trim() !== '1') {
        throw new Error('PostgreSQL SQL readiness probe returned an invalid value');
      }
      return {
        attemptCount: attempt + 1,
        pidOneCommand: 'postgres',
        sqlProbe: 1,
      };
    } catch (error) {
      lastReadinessError = error;
      await new Promise<void>((resolveDelay) => {
        setTimeout(resolveDelay, 250);
      });
    }
  }

  let logs = '';
  let logReadError: unknown;
  try {
    logs = (await docker(
      ['logs', containerId],
      'PostgreSQL container logs',
    )).stdout;
  } catch (error) {
    logReadError = error;
  }
  const readinessError = new Error(
    `PostgreSQL 17 did not become ready${
      logs.trim().length > 0 ? `:\n${logs.trim().slice(-8_000)}` : ''
    }`,
    lastReadinessError === undefined
      ? undefined
      : { cause: lastReadinessError },
  );
  if (logReadError !== undefined) {
    throw new AggregateError(
      [readinessError, logReadError],
      'PostgreSQL 17 readiness and log collection failed',
    );
  }
  throw readinessError;
}

export async function stopLocalPostgres17(
  containerId: string,
): Promise<void> {
  await docker(
    ['rm', '--force', containerId],
    'PostgreSQL 17 container cleanup',
  );
}

export async function startLocalPostgres17(
  containerName: string,
): Promise<LocalPostgres17Container> {
  let containerId: string | undefined;
  try {
    const cachedImage = await docker(
      ['image', 'inspect', '--format={{.Id}}', workshopPostgres17Image],
      'Cached PostgreSQL 17 image inspection',
    );
    const cachedImageId = imageIdSchema.parse(cachedImage.stdout.trim());

    const started = await docker(
      [
        'run',
        '--detach',
        '--rm',
        '--pull=never',
        `--name=${containerName}`,
        '--network=none',
        '--env=POSTGRES_HOST_AUTH_METHOD=trust',
        workshopPostgres17Image,
      ],
      'PostgreSQL 17 container start',
    );
    containerId = containerIdSchema.parse(started.stdout.trim());
    const readiness = await waitForPostgres17(containerId);
    const imageInspection = await docker(
      ['inspect', '--format={{.Image}}', containerId],
      'PostgreSQL container image inspection',
    );
    const containerImageId = imageIdSchema.parse(
      imageInspection.stdout.trim(),
    );
    if (containerImageId !== cachedImageId) {
      throw new Error(
        'PostgreSQL container did not use the inspected cached image',
      );
    }
    const networkInspection = await docker(
      ['inspect', '--format={{.HostConfig.NetworkMode}}', containerId],
      'PostgreSQL container network inspection',
    );
    if (networkInspection.stdout.trim() !== 'none') {
      throw new Error('PostgreSQL container is not network-isolated');
    }
    const publishedPorts = await docker(
      ['port', containerId],
      'PostgreSQL container published-port inspection',
    );
    if (publishedPorts.stdout.trim().length > 0) {
      throw new Error('PostgreSQL container unexpectedly published a host port');
    }
    const platformInspection = await docker(
      [
        'image',
        'inspect',
        '--format={{.Os}}/{{.Architecture}}',
        containerImageId,
      ],
      'PostgreSQL image platform inspection',
    );
    const containerPlatform = containerPlatformSchema.parse(
      platformInspection.stdout.trim(),
    );
    return Object.freeze({
      containerId,
      image: Object.freeze({
        reference: workshopPostgres17Image,
        containerImageId,
        containerPlatform,
        pullPolicy: 'never',
        networkMode: 'none',
        publishedHostPorts: 0,
        readiness,
      }),
    });
  } catch (error) {
    if (containerId === undefined) throw error;
    try {
      await stopLocalPostgres17(containerId);
    } catch (cleanupError) {
      // eslint-disable-next-line preserve-caught-error -- The aggregate already carries both failures.
      throw new AggregateError(
        [error, cleanupError],
        'PostgreSQL 17 startup and cleanup failed',
      );
    }
    throw error;
  }
}
