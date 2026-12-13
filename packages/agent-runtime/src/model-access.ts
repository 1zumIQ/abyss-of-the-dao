import 'server-only';

import type { AgentProvider } from '@daoyuan/agent-runtime/settings';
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

/** A provider key as read: its value, or none, with the store's rejection when it refused the read. */
type AgentProviderKeyRead =
  | Readonly<{ key: string }>
  | Readonly<{ key: null; storeFailure?: unknown }>;

function readKeyBinding(binding: unknown): Effect.Effect<Readonly<{ value: unknown; storeFailure?: unknown }>> {
  if (typeof binding === 'string') return Effect.succeed({ value: binding });
  // A Secrets Store binding: its get() rejects while the store has no such secret, and with no
  // other sign when the store itself fails, so the rejection is kept for a caller that needs the key.
  const secret = binding as Partial<SecretsStoreSecret> | null | undefined;
  const get = secret?.get;
  if (typeof get !== 'function') return Effect.succeed({ value: null });
  return portStep(() => get.call(secret)).pipe(Effect.match({
    onSuccess: (value) => ({ value }),
    onFailure: (storeFailure) => ({ value: null, storeFailure }),
  }));
}

const readProviderKey = Effect.fn('agent-runtime.read-provider-key')(function* (
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Effect.fn.Return<AgentProviderKeyRead> {
  const name = provider.apiKeySecret;
  if (name === null || !name.startsWith(access.keySecretPrefix)) return { key: null };
  const { value, storeFailure } = yield* readKeyBinding(Reflect.get(env, name));
  if (typeof value === 'string' && value !== '') return { key: value };
  return storeFailure === undefined ? { key: null } : { key: null, storeFailure };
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
  return runPromise(Effect.map(readProviderKey(env, access, provider), (read) => read.key));
}

/**
 * The provider key as {@link agentProviderKey} reads it, keeping the Secrets
 * Store's rejection so a caller that needs the key can name it as the cause.
 */
export function readAgentProviderKey(
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Promise<AgentProviderKeyRead> {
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
    : Effect.map(readProviderKey(env, access, provider), (read) => read.key !== null));
}

function agentAccessThroughGateway(access: AgentProvider['access']): boolean {
  return access === 'ai-gateway' || access === 'ai-gateway-anthropic' || access === 'ai-gateway-openai';
}
