import 'server-only';

import type { AgentProvider } from '@daoyuan/agent-runtime/settings';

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

async function readKeyBinding(binding: unknown): Promise<unknown> {
  if (typeof binding === 'string') return binding;
  // A Secrets Store binding: its get() rejects while the store has no such secret.
  const secret = binding as Partial<SecretsStoreSecret> | null | undefined;
  return typeof secret?.get === 'function' ? secret.get().catch(() => null) : null;
}

/**
 * The provider key a settings row names: a Worker secret or a Secrets Store
 * binding under the task's Agent key prefix. Only those names are read, so a
 * row cannot send any other binding to its endpoint.
 */
export async function agentProviderKey(
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Promise<string | null> {
  const name = provider.apiKeySecret;
  if (name === null || !name.startsWith(access.keySecretPrefix)) return null;
  const key = await readKeyBinding(Reflect.get(env, name));
  return typeof key === 'string' && key !== '' ? key : null;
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
export async function agentCredentialAvailable(
  env: AgentModelEnv,
  access: Pick<AgentModelAccess, 'keySecretPrefix' | 'gatewayBinding'>,
  provider: AgentProvider,
): Promise<boolean> {
  return agentAccessThroughGateway(provider.access)
    ? env.AI !== undefined && agentGatewayId(env, access, provider) !== null
    : await agentProviderKey(env, access, provider) !== null;
}

function agentAccessThroughGateway(access: AgentProvider['access']): boolean {
  return access === 'ai-gateway' || access === 'ai-gateway-anthropic' || access === 'ai-gateway-openai';
}
