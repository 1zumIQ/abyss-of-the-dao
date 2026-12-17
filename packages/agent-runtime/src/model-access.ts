import 'server-only';

import type { AgentProvider } from '@daoyuan/agent-runtime/settings';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * What a task brings to the shared model adapter: its own key secrets and AI
 * Gateways, so its credentials, logs, limits and spend stay apart. The App
 * configures it.
 */
export type AgentModelAccess = Readonly<{
  /** Names the Agent in errors. */
  agent: string;
  /** Only key secrets under this prefix are read for the task. */
  keySecretPrefix: string;
  /** Worker variable holding this task's AI Gateway ID. */
  gatewayBinding: string;
}>;

/**
 * The Worker bindings used by the gateway and direct provider transports.
 */
export type AgentModelEnv = object & Readonly<{ AI?: Ai; DAOYUAN_ENVIRONMENT: string }>;

class AgentCredentialReadFailed extends Data.TaggedError('AgentCredentialReadFailed')<{
  readonly cause: unknown;
}> {
  override readonly message = 'Could not read the Agent provider credential from Secrets Store';
}

function readKeyBinding(binding: unknown): Effect.Effect<string | null, AgentCredentialReadFailed> {
  if (typeof binding === 'string') return Effect.succeed(binding);
  const secret = binding as Partial<SecretsStoreSecret> | null | undefined;
  const get = secret?.get;
  if (typeof get !== 'function') return Effect.succeed(null);

  // On a Workers RPC method, get.call would invoke a remote method named "call".
  return portStep(() => Reflect.apply(get, secret, [])).pipe(Effect.catch((cause) => {
    // Secrets Store reports a missing entry by name, which can differ from the binding alias.
    if (cause instanceof Error && /^Secret "[^"]+" not found$/u.test(cause.message)) return Effect.succeed(null);
    return Effect.fail(new AgentCredentialReadFailed({ cause }));
  }));
}

const readProviderKey = Effect.fn('agent-runtime.read-provider-key')(function* (
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Effect.fn.Return<string | null, AgentCredentialReadFailed> {
  const name = provider.apiKeySecret;
  if (name === null || !name.startsWith(access.keySecretPrefix)) return null;
  const value = yield* readKeyBinding(Reflect.get(env, name));
  return typeof value === 'string' && value !== '' ? value : null;
});

/**
 * The provider key a settings row names: a Worker secret or a Secrets Store
 * binding under the task's Agent key prefix. Only those names are read, so a
 * row cannot send any other binding to its endpoint.
 */
export function agentProviderKey(
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Promise<string | null> {
  return runPromise(readProviderKey(env, access, provider));
}

export function agentGatewayId(
  env: AgentModelEnv,
  access: Pick<AgentModelAccess, 'gatewayBinding'>,
  provider: Pick<AgentProvider, 'access'>,
): string | null {
  if (!agentAccessThroughGateway(provider.access)) return null;
  const id: unknown = Reflect.get(env, access.gatewayBinding);
  return typeof id === 'string' && id.trim() !== '' ? id : null;
}

/** Checks the local bindings required by the selected transport. The gateway enforces billing on each request. */
export function agentCredentialAvailable(
  env: AgentModelEnv,
  access: Pick<AgentModelAccess, 'keySecretPrefix' | 'gatewayBinding'>,
  provider: AgentProvider,
): Promise<boolean> {
  return runPromise(agentAccessThroughGateway(provider.access)
    ? Effect.sync(() => env.AI !== undefined && agentGatewayId(env, access, provider) !== null)
    : Effect.map(readProviderKey(env, access, provider), (key) => key !== null));
}

function agentAccessThroughGateway(access: AgentProvider['access']): boolean {
  return access === 'ai-gateway' || access === 'ai-gateway-anthropic' || access === 'ai-gateway-openai';
}
