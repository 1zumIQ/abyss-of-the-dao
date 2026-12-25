import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  developmentInspectorPort,
  developmentPort,
  type InspectedDevelopmentZone,
} from './development-ports';
import { formatLocalEnvironmentFile, readLocalEnvironmentFile } from './local-environment';

type LocalEnvironment = ReturnType<typeof readLocalEnvironmentFile>;

/**
 * Hands the Worker Wiki's local variables in a private temporary file, removed
 * when Wrangler exits. A variable the local file leaves blank is left out, so
 * the Worker keeps the value its own configuration gives.
 */
function environmentFile(wikiLocal: LocalEnvironment): { path: string; remove: () => void } {
  const directory = mkdtempSync(join(tmpdir(), 'daoyuan-route-worker-env-'));
  const path = join(directory, '.env');
  const stated = Object.fromEntries(Object.entries(wikiLocal).filter(([, value]) => value !== ''));
  writeFileSync(path, formatLocalEnvironmentFile(stated), { mode: 0o600 });
  return { path, remove: () => { rmSync(directory, { recursive: true, force: true }); } };
}

/** Runs a path-route Worker locally on its zone's port, as its Preview environment binds it. */
export function runRouteWorkerDevelopment({ projectRoot, zone, variables }: Readonly<{
  projectRoot: string;
  zone: InspectedDevelopmentZone;
  /** Variables beside `DAOYUAN_ENVIRONMENT` that differ from the Preview environment's. */
  variables?: (wikiLocal: LocalEnvironment) => Readonly<Record<string, string>>;
}>): void {
  const wiki = resolve(projectRoot, '../wiki');
  const wikiLocal = readLocalEnvironmentFile(resolve(wiki, '.env.local'), resolve(wiki, '.env.example'));
  const file = environmentFile(wikiLocal);
  const child = spawn(resolve(projectRoot, 'node_modules/.bin/wrangler'), [
    'dev', '--env', 'preview', '--local', '--ip', '127.0.0.1',
    '--port', String(developmentPort(zone, process.env)),
    '--inspector-port', String(developmentInspectorPort(zone, process.env)),
    '--env-file', file.path,
    ...Object.entries({ DAOYUAN_ENVIRONMENT: 'development', ...variables?.(wikiLocal) })
      .flatMap(([name, value]) => ['--var', `${name}:${value}`]),
  ], { cwd: projectRoot, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => { child.kill(signal); });
  }
  child.once('exit', (code, signal) => {
    file.remove();
    if (signal !== null) process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
}
