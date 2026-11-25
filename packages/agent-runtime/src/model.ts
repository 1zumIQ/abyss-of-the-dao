import 'server-only';

import { type LanguageModel, type LanguageModelMiddleware, wrapLanguageModel } from 'ai';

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
  /** Worker variable holding this task's AI Gateway ID. */
  gatewayBinding: string;
}>;

/**
 * The Worker bindings used by the gateway and direct provider transports.
 */
export type AgentModelEnv = object & Readonly<{ AI?: Ai; DAOYUAN_ENVIRONMENT: string }>;
type ProviderOptions = Record<string, Record<string, string | boolean>>;
type ProviderModel = Parameters<typeof wrapLanguageModel>[0]['model'];
type CallOptions = Parameters<NonNullable<LanguageModelMiddleware['transformParams']>>[0]['params'];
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

/** Anthropic reads a prompt-cache breakpoint from these provider options on a tool, a message or a part. */
const ANTHROPIC_CACHE_BREAKPOINT = Object.freeze({ cacheControl: Object.freeze({ type: 'ephemeral' }) });

/** A copy of a tool, message or part carrying an Anthropic cache breakpoint beside its other provider options. */
function withBreakpoint<Target extends object>(target: Target): Target {
  const options = (target as { providerOptions?: Record<string, Record<string, unknown>> }).providerOptions ?? {};
  return { ...target, providerOptions: { ...options, anthropic: { ...options.anthropic, ...ANTHROPIC_CACHE_BREAKPOINT } } };
}

function lastIndexWhere<Item>(items: readonly Item[], test: (item: Item) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) if (test(items[index]!)) return index;
  return -1;
}

/**
 * Marks Anthropic prompt-cache breakpoints on every request of a turn: the
 * last tool definition (the tools come first in the prefix), the system
 * prompt, and the conversation's latest message, which rolls forward each
 * step so the next request reads everything before it from the cache. That
 * is three of the four breakpoints Anthropic allows. Anthropic caches nothing
 * without them, and Responses providers cache implicitly. The prefix holds as
 * long as the offered tools stay the same; Think's last allowed step offers
 * only its final-answer tool, so that one request writes a new prefix.
 */
function markAnthropicCacheBreakpoints(params: CallOptions): CallOptions {
  const tools = params.tools?.map((tool, index, all) => (index === all.length - 1 ? withBreakpoint(tool) : tool));
  const lastSystem = lastIndexWhere(params.prompt, ({ role }) => role === 'system');
  const lastMessage = lastIndexWhere(params.prompt, ({ role }) => role !== 'system');
  const prompt = params.prompt.map((message, index) => (
    index === lastSystem || index === lastMessage ? withBreakpoint(message) : message
  ));
  return { ...params, prompt, ...(tools === undefined ? {} : { tools }) };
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
  const anthropicMessages = settings.provider.access === 'anthropic' || settings.provider.access === 'ai-gateway-anthropic';
  return {
    model: wrapLanguageModel({
      model,
      middleware: {
        ...(anthropicMessages ? { transformParams: async ({ params }) => markAnthropicCacheBreakpoints(params) } : {}),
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
    case 'ai-gateway-anthropic':
    case 'ai-gateway-openai': {
      if (env.AI === undefined) throw new Error(`The ${access.agent} needs the AI binding for AI Gateway access`);
      const id = agentGatewayId(env, access, provider);
      if (id === null) throw new Error(`The ${access.agent} needs the ${access.gatewayBinding} binding for AI Gateway access`);
      const { createAI } = await import('agents/models/ai-sdk');
      const ai = createAI({
        binding: env.AI,
        id,
        metadata,
        // Every turn reads its own material; a cached answer is not this attempt's.
        skipCache: true,
      });
      // Third-party requests with no applicable credentials must fail at the gateway.
      const headers = { 'cf-aig-no-wholesale': 'true' };
      if (provider.access === 'ai-gateway-anthropic') {
        // The native SDK owns model capabilities; Gateway supplies the key.
        const { createAnthropic } = await import('@ai-sdk/anthropic');
        const anthropic = createAnthropic({ apiKey: 'managed-by-ai-gateway' });
        return {
          model: ai(anthropic(model), { headers }),
          providerOptions: effort === null ? {} : { anthropic: { effort } },
        };
      }
      if (provider.access === 'ai-gateway-openai') {
        // The native Responses tool loop, which the catalog's Chat Completions
        // translation does not exercise. The gateway names this endpoint
        // `openai/responses`, without the API's `/v1`, and routes by host.
        const { createOpenAI } = await import('@ai-sdk/openai');
        const openai = createOpenAI({ apiKey: 'managed-by-ai-gateway', baseURL: 'https://api.openai.com' });
        return {
          model: ai(openai.responses(model), { headers }),
          providerOptions: { openai: { store: false, ...(effort === null ? {} : { reasoningEffort: effort, forceReasoning: true }) } },
        };
      }
      return {
        // Settings require AI Gateway models to name their author, as catalog and Workers AI IDs do.
        model: ai(
          model as `${string}/${string}`,
          { headers, ...(effort === null ? {} : { reasoningEffort: effort as 'low' | 'medium' | 'high' }) },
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
