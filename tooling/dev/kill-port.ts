import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The processes using a port; fails when `lsof` could not look, which says nothing about the port. */
function portUsers(port: string): number[] {
  const { status, signal, error, stdout, stderr } = spawnSync('lsof', ['-t', '-i', `:${port}`], { encoding: 'utf8' });
  if (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new Error(`Cannot check port ${port}: ${missing ? 'lsof is not installed' : 'lsof could not start'}`, { cause: error });
  }
  const pids = stdout.split('\n').filter(Boolean).map(Number);
  // lsof also exits with 1, silently, when nothing uses the port.
  if (pids.length === 0 && status !== 0 && (status !== 1 || stderr.trim() !== '')) {
    throw new Error(`Cannot check port ${port}: lsof ${signal === null ? `exited with code ${status}` : `was terminated by ${signal}`}`);
  }
  return pids;
}

export function killPort(port: string): void {
  if (!/^\d+$/.test(port)) throw new Error(`Invalid port: ${port}`);
  const pids = portUsers(port);
  if (pids.length === 0) {
    console.log(`Port ${port} is already free.`);
    return;
  }
  console.log(`Port ${port} is occupied by PID(s): ${pids.join(', ')}. Killing...`);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
      console.log(`Sent SIGTERM to PID ${pid}`);
    } catch (error) {
      // A process that ended on its own has already released the port.
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw new Error(`Cannot stop PID ${pid} on port ${port}`, { cause: error });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    killPort(process.argv[2] || '3000');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
