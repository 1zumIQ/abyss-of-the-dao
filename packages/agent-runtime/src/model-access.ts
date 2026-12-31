import 'server-only';

import { agentAccessThroughGateway, type AgentProvider, type AgentSettingsPolicy } from '@daoyuan/agent-runtime/settings';
import * as z from 'zod';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * What a task brings to the shared model adapter: its own key secrets and AI
 * Gateways, so its credentials, logs, limits and spend stay apart. The App
 * configures it.
 */
export type AgentModelAccess = Pick<AgentSettingsPolicy, 'keySecretPrefix'> & Readonly<{
  /** Names the Agent in errors. */
  agent: string;
  /** Worker variable holding this task's AI Gateway ID. */
  gatewayBinding: string;
  /** Let the gateway bill OpenAI calls when it has no default OpenAI key. */
  allowOpenAIUnifiedBilling?: boolean;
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

const keyDictionary = z.record(z.string(), z.string());
// Parser errors can contain secret excerpts. Keep them out of the error chain.
const parseJson = Option.liftThrowable((raw: string): unknown => JSON.parse(raw));

const readProviderKey = Effect.fn('agent-runtime.read-provider-key')(function* (
  env: object,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Effect.fn.Return<string | null, AgentCredentialReadFailed> {
  const name = provider.apiKeySecret;
  if (name === null || !name.startsWith(access.keySecretPrefix)) return null;
  // TASK_KEY_ references select entries in TASK_KEYS. Only unbound environments
  // (including local development) use individual secrets.
  const binding: unknown = Reflect.get(env, access.keySecretPrefix.replace(/_$/u, 'S'));
  const raw = yield* readKeyBinding(binding === undefined ? Reflect.get(env, name) : binding);
  if (!raw) return null;
  if (binding === undefined) return raw;

  const keys = keyDictionary.safeParse(Option.getOrUndefined(parseJson(raw)));
  if (!keys.success) {
    return yield* Effect.fail(new AgentCredentialReadFailed({ cause: new Error('Invalid Agent key dictionary') }));
  }
  return Object.hasOwn(keys.data, name) ? keys.data[name] || null : null;
});

/** Resolve only the current task's credential for the selected provider. */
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
