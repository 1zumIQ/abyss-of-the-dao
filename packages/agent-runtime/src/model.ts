import 'server-only';

import { type LanguageModel, type LanguageModelMiddleware, wrapLanguageModel } from 'ai';

import { agentGatewayId, agentProviderKey, type AgentModelAccess, type AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import type { AgentProvider, AgentSettings } from '@daoyuan/agent-runtime/settings';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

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
export function createAgentModel(
  env: AgentModelEnv,
  access: AgentModelAccess,
  settings: AgentSettings,
  metadata: Readonly<Record<string, string>>,
): Promise<AgentModel> {
  return runPromise(Effect.map(createProviderModel(env, access, settings, metadata), ({ model, providerOptions }) => {
    const anthropicMessages = settings.provider.access === 'anthropic' || settings.provider.access === 'ai-gateway-anthropic';
    return {
      model: wrapLanguageModel({
        model,
        middleware: {
          ...(anthropicMessages
            ? { transformParams: ({ params }) => runPromise(Effect.sync(() => markAnthropicCacheBreakpoints(params))) }
            : {}),
          wrapStream: ({ doStream }) => runPromise(Effect.map(portStep(doStream), ({ stream, ...result }) => (
            { ...result, stream: stream.pipeThrough(batchStreamDeltas()) }
          ))),
        },
      }),
      providerOptions,
    };
  }));
}

/**
 * Builds the configured provider's model. Provider SDKs load only when a
 * turn needs them; AI Gateway calls go through the Worker's AI binding and
 * the environment's gateway, which selects credentials and billing.
 */
const createProviderModel = Effect.fn('agent-runtime.create-provider-model')(function* (
  env: AgentModelEnv,
  access: AgentModelAccess,
  settings: AgentSettings,
  metadata: Readonly<Record<string, string>>,
): Effect.fn.Return<Readonly<{ model: ProviderModel; providerOptions: ProviderOptions }>, unknown> {
  const { provider, model, effort } = settings;
  const baseURL = provider.baseUrl ?? undefined;
  switch (provider.access) {
    case 'ai-gateway':
    case 'ai-gateway-anthropic':
    case 'ai-gateway-openai': {
      if (env.AI === undefined) throw new Error(`The ${access.agent} needs the AI binding for AI Gateway access`);
      const id = agentGatewayId(env, access, provider);
      if (id === null) throw new Error(`The ${access.agent} needs the ${access.gatewayBinding} binding for AI Gateway access`);
      const { createAI } = yield* awaitPort(import('agents/models/ai-sdk'));
      const ai = createAI({
        binding: env.AI,
        id,
        metadata,
        // Every turn reads its own material; a cached answer is not this attempt's.
        skipCache: true,
      });
      const openAI = provider.access === 'ai-gateway-openai'
        || (provider.access === 'ai-gateway' && model.startsWith('openai/'));
      const headers: Record<string, string> = openAI && access.allowOpenAIUnifiedBilling
        ? {}
        : { 'cf-aig-no-wholesale': 'true' };
      if (provider.access === 'ai-gateway-anthropic') {
        // The native SDK owns model capabilities; Gateway supplies the key.
        const { createAnthropic } = yield* awaitPort(import('@ai-sdk/anthropic'));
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
        const { createOpenAI } = yield* awaitPort(import('@ai-sdk/openai'));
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
      const { createOpenAI } = yield* awaitPort(import('@ai-sdk/openai'));
      const openai = createOpenAI({ apiKey: (yield* requiredKey(env, access, provider)), baseURL });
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
      const { createAnthropic } = yield* awaitPort(import('@ai-sdk/anthropic'));
      return {
        model: createAnthropic({ apiKey: (yield* requiredKey(env, access, provider)), baseURL })(model),
        providerOptions: effort === null ? {} : { anthropic: { effort } },
      };
    }
  }
});

const requiredKey = Effect.fn('agent-runtime.required-key')(function* (env: object, access: AgentModelAccess, provider: AgentProvider): Effect.fn.Return<string, unknown> {
  const key = yield* awaitPort(agentProviderKey(env, access, provider));
  if (key === null) return yield* Effect.fail(new Error(`The ${access.agent} key secret of provider ${provider.id} is not set`));
  return key;
});
