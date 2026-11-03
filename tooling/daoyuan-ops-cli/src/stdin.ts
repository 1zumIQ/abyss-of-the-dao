/** Reads a piped secret; never prompts and refuses an interactive terminal. */
export async function readSecretStdin(
  stdin: NodeJS.ReadableStream & { isTTY?: boolean },
  options: Readonly<{ maxBytes: number; timeoutMs: number }>,
): Promise<string> {
  if (stdin.isTTY) throw new Error('Secret input must be piped; stdin is a terminal');
  const chunks: Buffer[] = [];
  let size = 0;
  await new Promise<void>((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out reading secret input from stdin')), options.timeoutMs);
    stdin.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > options.maxBytes) {
        clearTimeout(timer);
        reject(new Error(`Secret input exceeds ${options.maxBytes} bytes`));
        return;
      }
      chunks.push(buffer);
    });
    stdin.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    stdin.once('end', () => {
      clearTimeout(timer);
      resolvePromise();
    });
  });
  const secret = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/u, '');
  if (!secret) throw new Error('Secret input is empty');
  return secret;
}
