import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  developmentInspectorPort,
  developmentPort,
  developmentPortOffset,
} from '@daoyuan/config/development-ports';
import {
  formatLocalEnvironmentFile,
  readLocalEnvironmentFile,
} from '@daoyuan/config/local-environment';

const projectRoot = resolve(import.meta.dirname, '../..');
const wikiLocalFile = resolve(projectRoot, '../wiki/.env.local');
const wikiLocal = readLocalEnvironmentFile(wikiLocalFile, resolve(projectRoot, '../wiki/.env.example'));

/**
 * The Worker's local variables are Wiki's `.env.local`. A cloud session
 * without that file reads its environment variables through Wiki's template;
 * Wrangler takes them from a private temporary file removed when it exits.
 */
function environmentFile(): { path: string; remove: () => void } {
  if (existsSync(wikiLocalFile)) return { path: wikiLocalFile, remove: () => undefined };
  const directory = mkdtempSync(join(tmpdir(), 'daoyuan-notifications-env-'));
  const path = join(directory, '.env');
  writeFileSync(path, formatLocalEnvironmentFile(wikiLocal), { mode: 0o600 });
  return { path, remove: () => { rmSync(directory, { recursive: true, force: true }); } };
}

/**
 * Wiki's listener. The launcher sets it when it shifts every port; otherwise it
 * is Wiki's local origin, not a Preview origin a cloud environment may set.
 */
function authOrigin(): string {
  const shifted = developmentPortOffset(process.env) !== 0 ? process.env.DAOYUAN_AUTH_ORIGIN : undefined;
  return shifted || wikiLocal.DAOYUAN_AUTH_ORIGIN || 'http://127.0.0.1:3000';
}

const file = environmentFile();
const child = spawn(resolve(projectRoot, 'node_modules/.bin/wrangler'), [
  'dev', '--env', 'preview', '--local', '--ip', '127.0.0.1',
  '--port', process.env.DAOYUAN_NOTIFICATIONS_PORT ?? String(developmentPort('notifications', process.env)),
  '--inspector-port', String(developmentInspectorPort('notifications', process.env)),
  '--env-file', file.path,
  '--var', 'DAOYUAN_ENVIRONMENT:development',
  '--var', `DAOYUAN_AUTH_ORIGIN:${authOrigin()}`,
], { cwd: projectRoot, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { child.kill(signal); });
}
child.once('exit', (code, signal) => {
  file.remove();
  if (signal !== null) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
