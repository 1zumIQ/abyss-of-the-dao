import { execSync } from 'child_process';

const port = process.argv[2] || '3000';

if (!/^\d+$/.test(port)) {
  console.error(`Invalid port: ${port}`);
  process.exit(1);
}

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
