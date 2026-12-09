import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

/** Stdin did not end within the time a piped secret needs. */
class SecretInputTimedOut extends Data.TaggedError('SecretInputTimedOut')<{
  readonly waitedFor: 'secret input on stdin';
  readonly timeoutMs: number;
  readonly message: string;
}> {}

/** A piped secret that cannot be used: a terminal, too large, empty or unreadable. */
export class SecretInputRejected extends Data.TaggedError('SecretInputRejected')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

type SecretStdin = NodeJS.ReadableStream & { isTTY?: boolean; destroy?: () => void };

/** Collects stdin until it ends; interruption or settling leaves the stream paused and destroyed. */
const readToEnd = (stdin: SecretStdin, maxBytes: number) => Effect.callback<Buffer, SecretInputRejected>((resume) => {
  const chunks: Buffer[] = [];
  let size = 0;
  stdin.on('data', (chunk: Buffer | string) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) resume(Effect.fail(new SecretInputRejected({ message: `Secret input exceeds ${maxBytes} bytes` })));
    else chunks.push(buffer);
  });
  stdin.once('error', (error: Error) => {
    resume(Effect.fail(new SecretInputRejected({ message: error.message, cause: error })));
  });
  stdin.once('end', () => { resume(Effect.succeed(Buffer.concat(chunks))); });
}).pipe(Effect.ensuring(Effect.sync(() => {
  // An open or still-writing pipe would otherwise keep the process alive.
  stdin.removeAllListeners('data');
  stdin.pause();
  stdin.destroy?.();
})));

/** Reads a piped secret; never prompts and refuses an interactive terminal. */
export const readSecretStdin = Effect.fn('ops-cli.read-secret-stdin')(function* (
  stdin: SecretStdin,
  options: Readonly<{ maxBytes: number; timeoutMs: number }>,
) {
  if (stdin.isTTY) return yield* new SecretInputRejected({ message: 'Secret input must be piped; stdin is a terminal' });
  const content = yield* readToEnd(stdin, options.maxBytes).pipe(Effect.timeoutOrElse({
    duration: options.timeoutMs,
    orElse: () => Effect.fail(new SecretInputTimedOut({
      waitedFor: 'secret input on stdin',
      timeoutMs: options.timeoutMs,
      message: 'Timed out reading secret input from stdin',
    })),
  }));
  const secret = content.toString('utf8').replace(/\r?\n$/u, '');
  if (!secret) return yield* new SecretInputRejected({ message: 'Secret input is empty' });
  return secret;
});
