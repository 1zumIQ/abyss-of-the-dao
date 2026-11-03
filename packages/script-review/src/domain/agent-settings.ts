import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { scriptReviewSdkRevisionSchema } from '@daoyuan/script-review/domain/references';

const ScriptReviewAgentSettingsViewSchemaVersion = 1 as const;

/** How the Agent reaches its model: three direct provider APIs or Cloudflare AI Gateway. */
export const scriptReviewAgentAccessSchema = z.enum([
  'openai-compatible',
  'openai-responses',
  'anthropic',
  'ai-gateway',
]);

/** Reasoning effort each access method's provider options accept. */
const EFFORTS = Object.freeze({
  'openai-compatible': ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
  'openai-responses': ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
  anthropic: ['low', 'medium', 'high', 'xhigh', 'max'],
  'ai-gateway': ['low', 'medium', 'high'],
} as const satisfies Record<z.infer<typeof scriptReviewAgentAccessSchema>, readonly string[]>);

export const SCRIPT_REVIEW_AGENT_DEFAULTS = Object.freeze({ maxSteps: 120, promptTimeoutMinutes: 20 });
/** A review turn waits at most this long; the Workflow core enforces the same bound. */
export const SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES = 30;
const MAX_STEPS = 200;

/**
 * A provider key lives in a Worker secret whose name the provider row gives.
 * Only names under this prefix are read, so a row cannot send another
 * binding, such as a database credential, to an operator-chosen endpoint.
 */
export const SCRIPT_REVIEW_AGENT_KEY_SECRET_PREFIX = 'SCRIPT_REVIEW_AGENT_KEY_';

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/u);
const secretNameSchema = z.string().regex(new RegExp(`^${SCRIPT_REVIEW_AGENT_KEY_SECRET_PREFIX}[A-Z0-9_]{1,40}$`, 'u'));
const modelSchema = z.string().regex(/^[A-Za-z0-9@][A-Za-z0-9._:/@+-]{0,119}$/u);
const effortSchema = z.string().max(16).nullable();
const maxStepsSchema = z.number().int().min(1).max(MAX_STEPS);
const promptTimeoutMinutesSchema = z.number().int().min(1).max(SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES);
const baseUrlSchema = z.url({ protocol: /^https$/u }).max(500).refine((value) => {
  const url = new URL(value);
  return url.username === '' && url.password === '' && url.search === '' && url.hash === '';
}, { message: 'A provider base URL carries no credentials, query or fragment' });

/** One `providers` row as an operator stored it. */
const providerRowSchema = z.object({
  provider: slugSchema,
  access: scriptReviewAgentAccessSchema,
  base_url: baseUrlSchema.nullable(),
  api_key_secret: secretNameSchema.nullable(),
  gateway: slugSchema.nullable(),
}).superRefine((row, context) => {
  const issue = (column: string, message: string) => context.addIssue({ code: 'custom', path: [column], message });
  if (row.access === 'ai-gateway') {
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

/** The singleton `agent` row: which provider and model review, their budget and the SDK commit they use. */
const agentRowSchema = z.object({
  provider: slugSchema,
  model: modelSchema,
  effort: effortSchema,
  max_steps: maxStepsSchema,
  prompt_timeout_minutes: promptTimeoutMinutesSchema,
  sdk_revision: scriptReviewSdkRevisionSchema,
});

export type ScriptReviewAgentAccess = z.infer<typeof scriptReviewAgentAccessSchema>;

export type ScriptReviewAgentProvider = Readonly<{
  id: string;
  access: ScriptReviewAgentAccess;
  /** `null`: the provider API's own endpoint. */
  baseUrl: string | null;
  /** The Worker secret holding the key; `null` for AI Gateway. */
  apiKeySecret: string | null;
  /** `null`: the environment's own Script Review gateway. */
  gateway: string | null;
}>;

/** The Agent's provider, model and budget, fixed for each attempt when its analysis starts. */
export type ScriptReviewAgentSettings = Readonly<{
  provider: ScriptReviewAgentProvider;
  model: string;
  /** `null`: the provider's default effort. */
  effort: string | null;
  maxSteps: number;
  promptTimeoutMinutes: number;
  /** The published review SDK commit the review runs on. */
  sdkRevision: string;
}>;

/** The settings tables' rows, undecoded: operators edit them directly, so every read validates them. */
export type ScriptReviewAgentSettingsRows = Readonly<{
  agent: unknown;
  providers: readonly unknown[];
}>;

export type ScriptReviewAgentSettingsResult =
  | Readonly<{ kind: 'configured'; settings: ScriptReviewAgentSettings }>
  | Readonly<{ kind: 'unconfigured' }>
  /** Names the offending columns, never their values. */
  | Readonly<{ kind: 'invalid'; problems: readonly string[] }>;

function columns(table: string, error: z.ZodError): string[] {
  return [...new Set(error.issues.map(({ path }) => [table, ...path.map(String)].join('.')))];
}

/**
 * Decodes the operator-edited settings. No `agent` row leaves the Agent
 * unconfigured; any invalid row it relies on is reported by column.
 */
export function decodeScriptReviewAgentSettings(rows: ScriptReviewAgentSettingsRows): ScriptReviewAgentSettingsResult {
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

/**
 * The Agent model identity a report records: access method, provider row,
 * model and effort. Base URLs and keys are never part of it.
 */
export function scriptReviewAgentModelId(settings: ScriptReviewAgentSettings): string {
  return `${settings.provider.access}:${settings.provider.id}/${settings.model}@${settings.effort ?? 'default'}`;
}

/** The model's name alone in a recorded identity, without its access method, provider, namespace or effort. */
export function scriptReviewModelName(modelId: string): string {
  const model = /^[^:/]+:[^/]+\/(.+)@[^@]+$/u.exec(modelId)?.[1] ?? modelId;
  return model.slice(model.lastIndexOf('/') + 1);
}

const settingsViewSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('configured'),
    provider: z.object({
      id: slugSchema,
      access: scriptReviewAgentAccessSchema,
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
    /** Absent from views written before settings named an SDK commit. */
    sdkRevision: scriptReviewSdkRevisionSchema.optional(),
  }),
  z.object({ status: z.literal('unconfigured') }),
  z.object({ status: z.literal('invalid'), problems: z.array(z.string().min(1).max(200)).max(32) }),
]);

/** The read-only administration view of the Agent settings; it never carries a key. */
export const scriptReviewAgentSettingsViewCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewAgentSettingsViewSchemaVersion,
  dataSchema: settingsViewSchemaV1,
});

export type ScriptReviewAgentSettingsViewV1 = z.infer<typeof settingsViewSchemaV1>;

/** The administration view of decoded settings, with whether the key secret is set. */
export function scriptReviewAgentSettingsView(
  result: ScriptReviewAgentSettingsResult,
  keyConfigured: (provider: ScriptReviewAgentProvider) => boolean,
): ScriptReviewAgentSettingsViewV1 {
  if (result.kind === 'unconfigured') return { status: 'unconfigured' };
  if (result.kind === 'invalid') return { status: 'invalid', problems: result.problems.slice(0, 32) };
  const { settings } = result;
  return {
    status: 'configured',
    provider: { ...settings.provider, keyConfigured: keyConfigured(settings.provider) },
    model: settings.model,
    modelId: scriptReviewAgentModelId(settings),
    effort: settings.effort,
    maxSteps: settings.maxSteps,
    promptTimeoutMinutes: settings.promptTimeoutMinutes,
    sdkRevision: settings.sdkRevision,
  };
}
