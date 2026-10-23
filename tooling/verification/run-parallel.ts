import { spawn, type ChildProcess } from 'node:child_process';

// Runs each argument as a shell command at once, e.g. one `tsc -p` per
// tsconfig. Output is buffered per command so diagnostics never interleave.
// The first failure stops the others and sets the exit code.
const commands = process.argv.slice(2);
if (commands.length === 0) {
  throw new Error('run-parallel expects at least one command');
}

const running = new Set<ChildProcess>();
let failed = false;

const results = commands.map((command) => new Promise<void>((resolve) => {
  const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(child);
  const output: Buffer[] = [];
  child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
  child.stderr.on('data', (chunk: Buffer) => output.push(chunk));
  child.on('close', (code, signal) => {
    running.delete(child);
    // Commands stopped after another one failed add nothing new.
    if (!(failed && signal === 'SIGTERM')) {
      const text = Buffer.concat(output).toString();
      if (text.length > 0) process.stdout.write(`> ${command}\n${text}`);
    }
    if (code !== 0 && !failed) {
      failed = true;
      process.stderr.write(`Failed (${signal ?? code}): ${command}\n`);
      process.exitCode = code ?? 1;
      for (const other of running) other.kill('SIGTERM');
    }
    resolve();
  });
}));

await Promise.all(results);
