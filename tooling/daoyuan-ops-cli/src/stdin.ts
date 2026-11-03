/** Reads a piped secret; never prompts and refuses an interactive terminal. */
export async function readSecretStdin(
  stdin: NodeJS.ReadableStream & { isTTY?: boolean; destroy?: () => void },
  options: Readonly<{ maxBytes: number; timeoutMs: number }>,
): Promise<string> {
  if (stdin.isTTY) throw new Error('Secret input must be piped; stdin is a terminal');
  const chunks: Buffer[] = [];
  let size = 0;
  let timer: NodeJS.Timeout | undefined;
  try {
    await new Promise<void>((resolvePromise, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out reading secret input from stdin')), options.timeoutMs);
      stdin.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > options.maxBytes) reject(new Error(`Secret input exceeds ${options.maxBytes} bytes`));
        else chunks.push(buffer);
      });
      stdin.once('error', reject);
      stdin.once('end', () => resolvePromise());
    });
  } finally {
    // An open or still-writing pipe would otherwise keep the process alive.
    clearTimeout(timer);
    stdin.removeAllListeners('data');
    stdin.pause();
    stdin.destroy?.();
  }
  const secret = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/u, '');
  if (!secret) throw new Error('Secret input is empty');
  return secret;
}
