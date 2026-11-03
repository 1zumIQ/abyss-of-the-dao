import 'server-only';

import { DurableObject } from 'cloudflare:workers';

import {
  SCRIPT_REVIEW_AGENT_DEFAULTS,
  type ScriptReviewAgentSettingsRows,
} from '@daoyuan/script-review/domain/agent-settings';

/** The one settings object, which operators open by this name in the Cloudflare dashboard. */
const SCRIPT_REVIEW_SETTINGS_NAME = 'agent';

/** A stored row as SQLite returns it; Script Review decodes it. */
type SettingsRow = Record<string, SqlStorageValue>;

/**
 * The Script Review Agent's settings: the `providers` it may use and the
 * singleton `agent` row choosing a provider, model, effort and budget.
 * Operators edit the rows directly through Cloudflare's Durable Object data
 * studio or API, so Workshop only reads them and Script Review validates
 * every read; nothing in Workshop writes them. Columns are only ever added.
 */
export class WorkshopScriptReviewSettings extends DurableObject<CloudflareEnv> {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env);
    // Script Review decodes every read, so the tables hold no policy of their own.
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
      max_steps INTEGER NOT NULL DEFAULT ${SCRIPT_REVIEW_AGENT_DEFAULTS.maxSteps},
      prompt_timeout_minutes INTEGER NOT NULL DEFAULT ${SCRIPT_REVIEW_AGENT_DEFAULTS.promptTimeoutMinutes}
    )`);
    const agentColumns = ctx.storage.sql.exec<{ name: string }>('PRAGMA table_info(agent)').toArray();
    if (!agentColumns.some(({ name }) => name === 'sdk_revision')) {
      ctx.storage.sql.exec('ALTER TABLE agent ADD COLUMN sdk_revision TEXT');
    }
  }

  async readAgentSettings(): Promise<{ agent: SettingsRow | null; providers: SettingsRow[] }> {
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

/** The settings rows, as Script Review decodes them on every read. */
export function readScriptReviewAgentSettingsRows(
  namespace: DurableObjectNamespace<WorkshopScriptReviewSettings>,
): Promise<ScriptReviewAgentSettingsRows> {
  return namespace.getByName(SCRIPT_REVIEW_SETTINGS_NAME).readAgentSettings();
}
