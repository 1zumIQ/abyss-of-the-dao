import type { ChildProcess } from 'node:child_process';

/** The signals that stop a command. */
export const STOP_SIGNALS: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];

/**
 * While a streaming command's child runs in the terminal's process group, keeps
 * this process alive on every stop signal and passes each one to the child,
 * except SIGINT: the terminal already delivered that to the whole group.
 * Returns the function that removes the handlers.
 */
export function relayStopSignals(
  child: ChildProcess,
  onSignal: (signal: NodeJS.Signals) => void = () => {},
): () => void {
  const relay = (signal: NodeJS.Signals) => {
    onSignal(signal);
    if (signal !== 'SIGINT') child.kill(signal);
  };
  for (const signal of STOP_SIGNALS) process.on(signal, relay);
  return () => {
    for (const signal of STOP_SIGNALS) process.off(signal, relay);
  };
}
