import { connect } from 'node:net';
import { connect as connectTls } from 'node:tls';

import * as Effect from 'effect/Effect';

import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

export type DirectProbeOptions = Readonly<{
  probeDirect?: (host: string, port: number) => Promise<boolean>;
  runner?: EffectRunner;
}>;

type Target = Readonly<{ host: string; port: number; protocol: 'tcp' | 'tls' }>;

const probeDirectConnection = ({ host, port, protocol }: Target) => Effect.callback<boolean>((resume) => {
  const socket = protocol === 'tls'
    ? connectTls({ host, port, servername: host })
    : connect({ host, port });
  const finish = (connected: boolean) => {
    socket.destroy();
    resume(Effect.succeed(connected));
  };
  socket.once(protocol === 'tls' ? 'secureConnect' : 'connect', () => finish(true));
  socket.once('error', () => finish(false));
  return Effect.sync(() => socket.destroy());
}).pipe(
  // Dropped packets can leave either the connection or the TLS handshake hanging.
  Effect.timeoutOrElse({ duration: 3_000, orElse: () => Effect.succeed(false) }),
  Effect.withSpan('workshop.dev.direct-probe'),
);

/** Cloud sessions can block Postgres and HTTPS independently. */
export async function fallbackHttpsProxy(
  environment: Readonly<Record<string, string | undefined>>,
  target: Target,
  options: DirectProbeOptions,
): Promise<string | undefined> {
  const proxy = environment.HTTPS_PROXY || environment.https_proxy;
  if (!proxy) return undefined;
  const direct = options.probeDirect
    ? await options.probeDirect(target.host, target.port)
    : await runPromise(
        probeDirectConnection(target),
        options.runner === undefined ? {} : { runner: options.runner },
      );
  return direct ? undefined : proxy;
}
