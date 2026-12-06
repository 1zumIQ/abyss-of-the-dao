import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function killPort(port: string): void {
  if (!/^\d+$/.test(port)) throw new Error(`Invalid port: ${port}`);
  try {
    // Get all PIDs on the port. Use lsof -t -i :<port>
    const stdout = execSync(`lsof -t -i :${port}`).toString().trim();
    if (stdout) {
      const pids = stdout.split('\n').map(p => p.trim()).filter(Boolean);
      console.log(`Port ${port} is occupied by PID(s): ${pids.join(', ')}. Killing...`);
      for (const pidStr of pids) {
        const pid = Number(pidStr);
        if (isNaN(pid)) continue;
        try {
          process.kill(pid, 'SIGTERM');
          console.log(`Sent SIGTERM to PID ${pid}`);
        } catch {
          // If SIGTERM fails, try SIGKILL
          try {
            process.kill(pid, 'SIGKILL');
            console.log(`Sent SIGKILL to PID ${pid}`);
          } catch (killErr) {
            console.error(`Failed to kill PID ${pid}:`, killErr instanceof Error ? killErr.message : killErr);
          }
        }
      }
    } else {
      console.log(`Port ${port} is already free.`);
    }
  } catch {
    // lsof exits with code 1 if no process is listening on the port
    console.log(`Port ${port} is already free.`);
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
