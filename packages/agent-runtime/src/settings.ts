import { z } from 'zod';

import { agentSdkRevisionSchema } from '@daoyuan/agent-runtime/sdk';

/**
 * Operator-edited Agent settings: the `providers` a task may use and its
 * singleton `agent` row choosing a provider, model, effort, budget and SDK
 * commit. Each task owns one policy, with its own key secret prefix and
 * limits, and its own stored rows; the row shapes and their decoding are
 * shared, so every task's settings are edited and validated the same way.
 */

/** How an Agent reaches its model: directly, through the Gateway catalog, or through a native Gateway endpoint. */
export const agentAccessSchema = z.enum([
  'openai-compatible',
  'openai-responses',
  'anthropic',
  'ai-gateway',
  'ai-gateway-anthropic',
  'ai-gateway-openai',
]);

export type AgentAccess = z.infer<typeof agentAccessSchema>;

const ANTHROPIC_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const OPENAI_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

/** Reasoning effort each access method's provider options accept. */
const EFFORTS = Object.freeze({
  'openai-compatible': OPENAI_EFFORTS,
  'openai-responses': OPENAI_EFFORTS,
  anthropic: ANTHROPIC_EFFORTS,
  'ai-gateway': ['low', 'medium', 'high'],
  'ai-gateway-anthropic': ANTHROPIC_EFFORTS,
  'ai-gateway-openai': OPENAI_EFFORTS,
} as const satisfies Record<AgentAccess, readonly string[]>);

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/u);
const modelSchema = z.string().regex(/^[A-Za-z0-9@][A-Za-z0-9._:/@+-]{0,119}$/u);
const effortSchema = z.string().max(16).nullable();
const baseUrlSchema = z.url({ protocol: /^https$/u }).max(500).refine((value) => {
  const url = new URL(value);
  return url.username === '' && url.password === '' && url.search === '' && url.hash === '';
}, { message: 'A provider base URL carries no credentials, query or fragment' });

export type AgentProvider = Readonly<{
  id: string;
  access: AgentAccess;
  /** `null`: the provider API's own endpoint. */
  baseUrl: string | null;
  /** The Worker secret holding the key; `null` for AI Gateway. */
  apiKeySecret: string | null;
  /** `null`: the environment's own gateway of the task. */
  gateway: string | null;
}>;

/** An Agent's provider, model and budget, fixed for each run when it starts. */
export type AgentSettings = Readonly<{
  provider: AgentProvider;
  model: string;
  /** `null`: the provider's default effort. */
  effort: string | null;
  maxSteps: number;
  promptTimeoutMinutes: number;
  /** The published SDK commit the run works from. */
  sdkRevision: string;
}>;

/** The settings tables' rows, undecoded: operators edit them directly, so every read validates them. */
export type AgentSettingsRows = Readonly<{
  agent: unknown;
  providers: readonly unknown[];
}>;

export type AgentSettingsResult =
  | Readonly<{ kind: 'configured'; settings: AgentSettings }>
  | Readonly<{ kind: 'unconfigured' }>
  /** Names the offending columns, never their values. */
  | Readonly<{ kind: 'invalid'; problems: readonly string[] }>;

function columns(table: string, error: z.ZodError): string[] {
  return [...new Set(error.issues.map(({ path }) => [table, ...path.map(String)].join('.')))];
}

/**
 * The Agent model identity a result records: access method, provider row,
 * model and effort. Base URLs and keys are never part of it.
 */
export function agentModelId(settings: AgentSettings): string {
  return `${settings.provider.access}:${settings.provider.id}/${settings.model}@${settings.effort ?? 'default'}`;
}

/** The model's name alone in a recorded identity, without its access method, provider, namespace or effort. */
export function agentModelName(modelId: string): string {
  const model = /^[^:/]+:[^/]+\/(.+)@[^@]+$/u.exec(modelId)?.[1] ?? modelId;
  return model.slice(model.lastIndexOf('/') + 1);
}

export type AgentSettingsPolicyOptions = Readonly<{
  /**
   * A provider key lives in a Worker secret whose name the provider row gives.
   * Only names under this prefix are read, so a row cannot send another
   * binding, such as a database credential, to an operator-chosen endpoint.
   */
  keySecretPrefix: string;
  /** What a stored `agent` row defaults to. */
  defaults: Readonly<{ maxSteps: number; promptTimeoutMinutes: number }>;
  maxSteps: number;
  /** A turn waits at most this long; the task's Workflow enforces the same bound. */
  maxPromptTimeoutMinutes: number;
}>;

/** One task's settings policy: its limits, the decoding of its rows and their administration view. */
export function createAgentSettingsPolicy(options: AgentSettingsPolicyOptions) {
  const { keySecretPrefix } = options;
  const secretNameSchema = z.string().regex(new RegExp(`^${keySecretPrefix}[A-Z0-9_]{1,40}$`, 'u'));
  const maxStepsSchema = z.number().int().min(1).max(options.maxSteps);
  const promptTimeoutMinutesSchema = z.number().int().min(1).max(options.maxPromptTimeoutMinutes);

  /** One `providers` row as an operator stored it. */
  const providerRowSchema = z.object({
    provider: slugSchema,
    access: agentAccessSchema,
    base_url: baseUrlSchema.nullable(),
    api_key_secret: secretNameSchema.nullable(),
    gateway: slugSchema.nullable(),
  }).superRefine((row, context) => {
    const issue = (column: string, message: string) => context.addIssue({ code: 'custom', path: [column], message });
    if (row.access === 'ai-gateway' || row.access === 'ai-gateway-anthropic' || row.access === 'ai-gateway-openai') {
      // AI Gateway holds the provider credentials and has no base URL of its own.
      if (row.base_url !== null) issue('base_url', 'AI Gateway access has no base URL');
      if (row.api_key_secret !== null) issue('api_key_secret', 'AI Gateway access needs no key');
      return;
    }
    if (row.gateway !== null) issue('gateway', 'Only AI Gateway access names a gateway');
    if (row.api_key_secret === null) issue('api_key_secret', 'Direct provider access needs a key secret');
    if (row.access === 'openai-compatible' && row.base_url === null) {
      issue('base_url', 'OpenAI-compatible access needs a base URL');
    }
  });

  /** The singleton `agent` row: which provider and model work, their budget and the SDK commit they use. */
  const agentRowSchema = z.object({
    provider: slugSchema,
    model: modelSchema,
    effort: effortSchema,
    max_steps: maxStepsSchema,
    prompt_timeout_minutes: promptTimeoutMinutesSchema,
    sdk_revision: agentSdkRevisionSchema,
  });

  /** The read-only administration view of the settings; it never carries a key. */
  const viewSchema = z.discriminatedUnion('status', [
    z.object({
      status: z.literal('configured'),
      provider: z.object({
        id: slugSchema,
        access: agentAccessSchema,
        baseUrl: baseUrlSchema.nullable(),
        apiKeySecret: secretNameSchema.nullable(),
        /** Whether the named secret is set; its value is never shown. */
        keyConfigured: z.boolean(),
        gateway: slugSchema.nullable(),
      }),
      model: modelSchema,
      modelId: z.string().min(1).max(200),
      effort: effortSchema,
      maxSteps: maxStepsSchema,
      promptTimeoutMinutes: promptTimeoutMinutesSchema,
      sdkRevision: agentSdkRevisionSchema,
    }),
    z.object({ status: z.literal('unconfigured') }),
    z.object({ status: z.literal('invalid'), problems: z.array(z.string().min(1).max(200)).max(32) }),
  ]);

  /**
   * Decodes the operator-edited settings. No `agent` row leaves the Agent
   * unconfigured; any invalid row it relies on is reported by column.
   */
  function decode(rows: AgentSettingsRows): AgentSettingsResult {
    if (rows.agent === null || rows.agent === undefined) return { kind: 'unconfigured' };
    const agent = agentRowSchema.safeParse(rows.agent);
    if (!agent.success) return { kind: 'invalid', problems: columns('agent', agent.error) };
    const providerRow = rows.providers.find((row) => (
      typeof row === 'object' && row !== null && (row as { provider?: unknown }).provider === agent.data.provider
    ));
    if (providerRow === undefined) return { kind: 'invalid', problems: ['agent.provider'] };
    const provider = providerRowSchema.safeParse(providerRow);
    if (!provider.success) return { kind: 'invalid', problems: columns(`providers.${agent.data.provider}`, provider.error) };
    const { effort } = agent.data;
    if (effort !== null && !(EFFORTS[provider.data.access] as readonly string[]).includes(effort)) {
      return { kind: 'invalid', problems: ['agent.effort'] };
    }
    // AI Gateway names models by catalog ID (`<author>/<model>`) or Workers AI ID (`@cf/...`).
    if (provider.data.access === 'ai-gateway' && !agent.data.model.includes('/')) {
      return { kind: 'invalid', problems: ['agent.model'] };
    }
    // The native endpoints take vendor model IDs, without a Gateway catalog prefix.
    if ((provider.data.access === 'ai-gateway-anthropic' || provider.data.access === 'ai-gateway-openai')
      && agent.data.model.includes('/')) {
      return { kind: 'invalid', problems: ['agent.model'] };
    }
    return {
      kind: 'configured',
      settings: {
        provider: {
          id: provider.data.provider,
          access: provider.data.access,
          baseUrl: provider.data.base_url,
          apiKeySecret: provider.data.api_key_secret,
          gateway: provider.data.gateway,
        },
        model: agent.data.model,
        effort,
        maxSteps: agent.data.max_steps,
        promptTimeoutMinutes: agent.data.prompt_timeout_minutes,
        sdkRevision: agent.data.sdk_revision,
      },
    };
  }

  /** The administration view of decoded settings, with whether the key secret is set. */
  function view(
    result: AgentSettingsResult,
    keyConfigured: (provider: AgentProvider) => boolean,
  ): z.infer<typeof viewSchema> {
    if (result.kind === 'unconfigured') return { status: 'unconfigured' };
    if (result.kind === 'invalid') return { status: 'invalid', problems: result.problems.slice(0, 32) };
    const { settings } = result;
    return {
      status: 'configured',
      provider: { ...settings.provider, keyConfigured: keyConfigured(settings.provider) },
      model: settings.model,
      modelId: agentModelId(settings),
      effort: settings.effort,
      maxSteps: settings.maxSteps,
      promptTimeoutMinutes: settings.promptTimeoutMinutes,
      sdkRevision: settings.sdkRevision,
    };
  }

  return Object.freeze({
    keySecretPrefix,
    defaults: Object.freeze({ ...options.defaults }),
    maxPromptTimeoutMinutes: options.maxPromptTimeoutMinutes,
    decode,
    view,
    viewSchema,
  });
}

export type AgentSettingsPolicy = ReturnType<typeof createAgentSettingsPolicy>;
export type AgentSettingsView = z.infer<AgentSettingsPolicy['viewSchema']>;
