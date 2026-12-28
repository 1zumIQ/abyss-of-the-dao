import * as z from 'zod';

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

export type AgentProvider = Readonly<z.output<AgentSettingsPolicy['settingsSchema']>['provider']>;

/** An Agent's provider, model and budget, fixed for each run when it starts. */
export type AgentSettings = Readonly<z.output<AgentSettingsPolicy['settingsSchema']> & { provider: AgentProvider }>;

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

/** Whether AI Gateway holds the provider credentials, whichever API the access speaks through it. */
export function agentAccessThroughGateway(access: AgentProvider['access']): boolean {
  return access === 'ai-gateway' || access === 'ai-gateway-anthropic' || access === 'ai-gateway-openai';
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

type AgentBudgetLimits = Readonly<{ maxSteps: number; maxPromptTimeoutMinutes: number }>;

export type AgentSettingsPolicyOptions = AgentBudgetLimits & Readonly<{
  /**
   * A provider row names an entry in the task's key dictionary or a local secret.
   * Only names under this prefix are read, so a row cannot send another
   * binding, such as a database credential, to an operator-chosen endpoint.
   */
  keySecretPrefix: string;
  /** What a stored `agent` row defaults to. */
  defaults: Readonly<{ maxSteps: number; promptTimeoutMinutes: number }>;
  /** Earlier limits still valid in operator rows and snapshots of runs already admitted. */
  storedLimits?: AgentBudgetLimits;
}>;

/** One task's settings policy: its limits, the decoding of its rows and their administration view. */
export function createAgentSettingsPolicy(options: AgentSettingsPolicyOptions) {
  const { keySecretPrefix } = options;
  const secretNameSchema = z.string().regex(new RegExp(`^${keySecretPrefix}[A-Z0-9_]{1,40}$`, 'u'));
  const storedLimits = options.storedLimits ?? options;
  const positiveInteger = z.number().int().positive();

  /** One `providers` row as an operator stored it. */
  const providerRowSchema = z.object({
    provider: slugSchema,
    access: agentAccessSchema,
    base_url: baseUrlSchema.nullable(),
    api_key_secret: secretNameSchema.nullable(),
  }).superRefine((row, context) => {
    const issue = (column: string, message: string) => context.addIssue({ code: 'custom', path: [column], message });
    if (agentAccessThroughGateway(row.access)) {
      // AI Gateway holds the provider credentials and has no base URL of its own.
      if (row.base_url !== null) issue('base_url', 'AI Gateway access has no base URL');
      if (row.api_key_secret !== null) issue('api_key_secret', 'AI Gateway access needs no key');
      return;
    }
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
    max_steps: positiveInteger.max(storedLimits.maxSteps),
    prompt_timeout_minutes: positiveInteger.max(storedLimits.maxPromptTimeoutMinutes),
    sdk_revision: agentSdkRevisionSchema,
  });

  // A pending command replays the settings it pinned, even after the admission limits fall.
  const settingsSchema = z.object({
    provider: z.object({
      id: providerRowSchema.shape.provider,
      access: providerRowSchema.shape.access,
      baseUrl: providerRowSchema.shape.base_url,
      apiKeySecret: providerRowSchema.shape.api_key_secret,
      // Historical snapshots keep this field. Requests use the deployment binding.
      gateway: z.string().min(1).max(64).nullable(),
    }),
    model: agentRowSchema.shape.model,
    effort: agentRowSchema.shape.effort,
    maxSteps: agentRowSchema.shape.max_steps,
    promptTimeoutMinutes: agentRowSchema.shape.prompt_timeout_minutes,
    sdkRevision: agentRowSchema.shape.sdk_revision,
  });

  /** The read-only administration view of the settings; it never carries a key. */
  const viewSchema = z.discriminatedUnion('status', [
    settingsSchema.extend({
      status: z.literal('configured'),
      maxSteps: positiveInteger.max(options.maxSteps),
      promptTimeoutMinutes: positiveInteger.max(options.maxPromptTimeoutMinutes),
      provider: settingsSchema.shape.provider.extend({ keyConfigured: z.boolean() }),
      modelId: z.string().min(1).max(200),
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
      typeof row === 'object' && row !== null && 'provider' in row && row.provider === agent.data.provider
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
          gateway: null,
        },
        model: agent.data.model,
        effort,
        // Apply today's limits to new runs without changing the operator's stored row.
        maxSteps: Math.min(agent.data.max_steps, options.maxSteps),
        promptTimeoutMinutes: Math.min(agent.data.prompt_timeout_minutes, options.maxPromptTimeoutMinutes),
        sdkRevision: agent.data.sdk_revision,
      },
    };
  }

  /** The administration view of decoded settings, with whether the key secret is set. */
  function view(
    result: AgentSettingsResult,
    keyConfigured: boolean,
  ): z.infer<typeof viewSchema> {
    if (result.kind === 'unconfigured') return { status: 'unconfigured' };
    if (result.kind === 'invalid') return { status: 'invalid', problems: result.problems.slice(0, 32) };
    const { settings } = result;
    return {
      status: 'configured',
      provider: { ...settings.provider, keyConfigured },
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
    settingsSchema,
    viewSchema,
  });
}

export type AgentSettingsPolicy = ReturnType<typeof createAgentSettingsPolicy>;
export type AgentSettingsView = z.infer<AgentSettingsPolicy['viewSchema']>;
