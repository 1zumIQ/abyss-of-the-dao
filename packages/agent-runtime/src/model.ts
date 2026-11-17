import 'server-only';

import { type LanguageModel, wrapLanguageModel } from 'ai';

import type { AgentProvider, AgentSettings } from '@daoyuan/agent-runtime/settings';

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
  /** Each environment's own AI Gateway of the task, used when a provider row names none. */
  gateways: Readonly<Record<string, string>>;
}>;

/**
 * The Worker environment a model is reached through: its AI binding, its
 * environment name, which selects the task's gateway, and the key secrets the
 * settings rows name.
 */
export type AgentModelEnv = object & Readonly<{ AI?: Ai; DAOYUAN_ENVIRONMENT: string }>;
type ProviderOptions = Record<string, Record<string, string | boolean>>;
type ProviderModel = Parameters<typeof wrapLanguageModel>[0]['model'];
type StreamDelta = Readonly<{
  type: 'text-delta' | 'reasoning-delta' | 'tool-input-delta';
  id: string;
  delta: string;
  providerMetadata?: unknown;
}>;

// A Workflow reads the answer once complete, so nothing needs a token as it arrives.
const STREAM_DELTA_BATCH_CHARS = 4_096;

/** The model a turn uses and the per-call options that carry its effort. */
export type AgentModel = Readonly<{ model: LanguageModel; providerOptions: ProviderOptions }>;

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

/** Whether the provider can be reached: its key is set, or the AI binding exists for AI Gateway. */
export async function agentCredentialAvailable(
  env: AgentModelEnv,
  access: Pick<AgentModelAccess, 'keySecretPrefix'>,
  provider: AgentProvider,
): Promise<boolean> {
  return provider.access === 'ai-gateway' || provider.access === 'ai-gateway-anthropic'
    ? env.AI !== undefined
    : await agentProviderKey(env, access, provider) !== null;
}

function isStreamDelta(part: { type: string }): part is StreamDelta {
  return part.type === 'text-delta' || part.type === 'reasoning-delta' || part.type === 'tool-input-delta';
}

/**
 * Joins consecutive deltas of one content block. Think stores and forwards each
 * stream part, and that work per token is most of a turn's CPU, enough to
 * pass the Durable Object limit. Deltas whose provider metadata differs stay
 * apart, because that metadata can carry a reasoning signature.
 */
function batchStreamDeltas<Part extends { type: string }>(): TransformStream<Part, Part> {
  let pending: { -readonly [Key in keyof StreamDelta]: StreamDelta[Key] } | null = null;
  let pendingMetadata: string | undefined;
  const flush = (controller: TransformStreamDefaultController<Part>) => {
    if (pending !== null) controller.enqueue(pending as unknown as Part);
    pending = null;
  };
  return new TransformStream({
    transform(part, controller) {
      if (!isStreamDelta(part)) {
        flush(controller);
        controller.enqueue(part);
        return;
      }
      const metadata = JSON.stringify(part.providerMetadata);
      if (pending?.type === part.type && pending.id === part.id && pendingMetadata === metadata) {
        pending.delta += part.delta;
      } else {
        flush(controller);
        pending = { ...part };
        pendingMetadata = metadata;
      }
      if (pending.delta.length >= STREAM_DELTA_BATCH_CHARS) flush(controller);
    },
    flush,
  });
}

/** The configured provider's model, streaming batched deltas. */
export async function createAgentModel(
  env: AgentModelEnv,
  access: AgentModelAccess,
  settings: AgentSettings,
  metadata: Readonly<Record<string, string>>,
): Promise<AgentModel> {
  const { model, providerOptions } = await createProviderModel(env, access, settings, metadata);
  return {
    model: wrapLanguageModel({
      model,
      middleware: {
        wrapStream: async ({ doStream }) => {
          const { stream, ...result } = await doStream();
          return { ...result, stream: stream.pipeThrough(batchStreamDeltas()) };
        },
      },
    }),
    providerOptions,
  };
}

/**
 * Builds the configured provider's model. Provider SDKs load only when a
 * turn needs them; AI Gateway calls go through the Worker's AI binding and
 * the environment's gateway, which hold the provider credentials.
 */
async function createProviderModel(
  env: AgentModelEnv,
  access: AgentModelAccess,
  settings: AgentSettings,
  metadata: Readonly<Record<string, string>>,
): Promise<Readonly<{ model: ProviderModel; providerOptions: ProviderOptions }>> {
  const { provider, model, effort } = settings;
  const baseURL = provider.baseUrl ?? undefined;
  switch (provider.access) {
    case 'ai-gateway':
    case 'ai-gateway-anthropic': {
      if (env.AI === undefined) throw new Error(`The ${access.agent} needs the AI binding for AI Gateway access`);
      const { createAI } = await import('agents/models/ai-sdk');
      const ai = createAI({
        binding: env.AI,
        id: provider.gateway ?? access.gateways[env.DAOYUAN_ENVIRONMENT],
        metadata,
        // Every turn reads its own material; a cached answer is not this attempt's.
        skipCache: true,
      });
      if (provider.access === 'ai-gateway-anthropic') {
        // The native SDK owns model capabilities; Gateway supplies the key.
        const { createAnthropic } = await import('@ai-sdk/anthropic');
        const anthropic = createAnthropic({ apiKey: 'managed-by-ai-gateway' });
        return {
          model: ai(anthropic(model)),
          providerOptions: effort === null ? {} : { anthropic: { effort } },
        };
      }
      return {
        // Settings require AI Gateway models to name their author, as catalog and Workers AI IDs do.
        model: ai(
          model as `${string}/${string}`,
          effort === null ? {} : { reasoningEffort: effort as 'low' | 'medium' | 'high' },
        ),
        providerOptions: {},
      };
    }
    case 'openai-compatible':
    case 'openai-responses': {
      const { createOpenAI } = await import('@ai-sdk/openai');
      const openai = createOpenAI({ apiKey: await requiredKey(env, access, provider), baseURL });
      const options = {
        // The Responses API keeps requests server-side by default; submitted material is not to be retained.
        ...(provider.access === 'openai-responses' ? { store: false } : {}),
        // The SDK sends a Responses effort only to model IDs it recognizes as
        // reasoning models, which a relay's own model IDs are not.
        ...(effort === null ? {} : {
          reasoningEffort: effort,
          ...(provider.access === 'openai-responses' ? { forceReasoning: true } : {}),
        }),
      };
      return {
        model: provider.access === 'openai-compatible' ? openai.chat(model) : openai.responses(model),
        providerOptions: Object.keys(options).length === 0 ? {} : { openai: options },
      };
    }
    case 'anthropic': {
      const { createAnthropic } = await import('@ai-sdk/anthropic');
      return {
        model: createAnthropic({ apiKey: await requiredKey(env, access, provider), baseURL })(model),
        providerOptions: effort === null ? {} : { anthropic: { effort } },
      };
    }
  }
}

async function requiredKey(env: object, access: AgentModelAccess, provider: AgentProvider): Promise<string> {
  const key = await agentProviderKey(env, access, provider);
  if (key === null) throw new Error(`The ${access.agent} key secret of provider ${provider.id} is not set`);
  return key;
}
