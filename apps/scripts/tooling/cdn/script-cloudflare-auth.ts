import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const execFileAsync = promisify(execFile);
const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const root = path.resolve(scriptsAppRoot, '../..');

const wranglerTokenSchema = z.object({
  token: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
});

export async function readWranglerAuthToken(
  options: Readonly<{ repositoryRoot?: string; environment?: Readonly<Record<string, string | undefined>> }> = {},
): Promise<string> {
  const { stdout } = await execFileAsync(
    'pnpm',
    ['--filter', '@daoyuan/scripts', 'exec', 'wrangler', 'auth', 'token', '--json'],
    { cwd: options.repositoryRoot ?? root, ...(options.environment ? { env: { ...options.environment } as NodeJS.ProcessEnv } : {}) },
  );
  const parsed = wranglerTokenSchema.parse(JSON.parse(stdout) as unknown);
  const token = parsed.token ?? parsed.value;
  if (!token) {
    throw new Error('Unable to read Wrangler auth token');
  }
  return token;
}
