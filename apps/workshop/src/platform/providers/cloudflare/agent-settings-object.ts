import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { DurableObject } from 'cloudflare:workers';

import { agentCredentialAvailable, agentGatewayId, type AgentModelAccess } from '@daoyuan/agent-runtime/model-access';
import type { AgentSettingsPolicy, AgentSettingsRows, AgentSettingsView } from '@daoyuan/agent-runtime/settings';

/** The one settings object of a task, which operators open by this name in the Cloudflare dashboard. */
const AGENT_SETTINGS_NAME = 'agent';

/** A stored row as SQLite returns it; the task's settings policy decodes it. */
type SettingsRow = Record<string, SqlStorageValue>;

/**
 * One task's Agent settings: the `providers` it may use and the singleton
 * `agent` row choosing a provider, model, effort, budget and SDK commit.
 * Operators edit the rows directly through Cloudflare's Durable Object data
 * studio or API, so Workshop only reads them and the task's policy validates
 * every read; nothing in Workshop writes them. Columns are only ever added.
 * Each task has its own class and namespace, so its rows are its own.
 */
export abstract class WorkshopAgentSettingsObject extends DurableObject<CloudflareEnv> {
  constructor(
    ctx: DurableObjectState,
    env: CloudflareEnv,
    defaults: AgentSettingsPolicy['defaults'],
  ) {
    super(ctx, env);
    // The policy decodes every read, so the tables hold no policy of their own.
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS providers (
      provider TEXT PRIMARY KEY,
      access TEXT NOT NULL,
      base_url TEXT,
      api_key_secret TEXT,
      gateway TEXT
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS agent (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      effort TEXT,
      max_steps INTEGER NOT NULL DEFAULT ${defaults.maxSteps},
      prompt_timeout_minutes INTEGER NOT NULL DEFAULT ${defaults.promptTimeoutMinutes}
    )`);
    const agentColumns = ctx.storage.sql.exec<{ name: string }>('PRAGMA table_info(agent)').toArray();
    if (!agentColumns.some(({ name }) => name === 'sdk_revision')) {
      ctx.storage.sql.exec('ALTER TABLE agent ADD COLUMN sdk_revision TEXT');
    }
  }

  readAgentSettings(): { agent: SettingsRow | null; providers: SettingsRow[] } {
    const { sql } = this.ctx.storage;
    const [agent] = sql.exec<SettingsRow>(
      'SELECT provider, model, effort, max_steps, prompt_timeout_minutes, sdk_revision FROM agent WHERE id = 1',
    ).toArray();
    const providers = sql.exec<SettingsRow>(
      'SELECT provider, access, base_url, api_key_secret, gateway FROM providers',
    ).toArray();
    return { agent: agent ?? null, providers };
  }
}

/** The settings rows, as the task's policy decodes them on every read. */
export function readAgentSettingsRows(
  namespace: DurableObjectNamespace<WorkshopAgentSettingsObject>,
): Promise<AgentSettingsRows> {
  return namespace.getByName(AGENT_SETTINGS_NAME).readAgentSettings();
}

/**
 * A task's Agent settings as administrators see them: the decoded rows, or the
 * columns that keep them invalid, and whether the provider's credential is
 * set. Key values never leave the Worker.
 */
export function readAgentSettingsView(
  env: Parameters<typeof agentCredentialAvailable>[0],
  task: Readonly<{
    namespace: DurableObjectNamespace<WorkshopAgentSettingsObject>;
    policy: AgentSettingsPolicy;
    model: AgentModelAccess;
  }>,
): Promise<AgentSettingsView> {
  return runPromise(Effect.gen(function* () {
    const result = task.policy.decode(yield* portStep(() => readAgentSettingsRows(task.namespace)));
    const keyConfigured = result.kind === 'configured'
      && (yield* portStep(() => agentCredentialAvailable(env, task.model, result.settings.provider)));
    const view = task.policy.view(result, keyConfigured);
    if (view.status === 'configured') view.provider.gateway = agentGatewayId(env, task.model, view.provider);
    return view;
  }));
}
