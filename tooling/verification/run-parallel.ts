import { spawn, type ChildProcess } from 'node:child_process';

// Turbo may be running several workspace typechecks on the same runner.
// Buffer output per command so diagnostics never interleave.
// The first failure stops the others and sets the exit code.
const commands = process.argv.slice(2);
if (commands.length === 0) {
  throw new Error('run-parallel expects at least one command');
}

const running = new Set<ChildProcess>();
let failed = false;

const run = (command: string) => new Promise<void>((resolve) => {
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
});

const parallelism = Number(process.env.DAOYUAN_STATIC_WORKERS || commands.length);
if (!Number.isInteger(parallelism) || parallelism < 1) throw new Error('Expected a positive static worker count');
await Promise.all(Array.from({ length: Math.min(parallelism, commands.length) }, async () => {
  while (!failed && commands.length) await run(commands.shift()!);
}));
