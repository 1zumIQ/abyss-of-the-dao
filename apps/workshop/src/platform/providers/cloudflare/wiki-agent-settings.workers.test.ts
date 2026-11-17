import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';
import { wikiAgentSettingsPolicy } from '@daoyuan/wiki-authoring/agent/settings';

import { WorkshopWikiAgentSettings } from './wiki-agent-settings';

/** A Durable Object SQLite handle over an in-memory database. */
function sqliteStorage() {
  const database = new DatabaseSync(':memory:');
  return {
    database,
    storage: {
      sql: {
        exec(query: string, ...bindings: (string | number | null)[]) {
          const statement = database.prepare(query);
          const rows = /^\s*(SELECT|PRAGMA)/iu.test(query) ? statement.all(...bindings) : (statement.run(...bindings), []);
          return { toArray: () => rows.map((row) => ({ ...row })) };
        },
      },
    },
  };
}

it('keeps the WikiSummaryAgent\'s own rows under its own defaults and key prefix', async () => {
  const { database, storage } = sqliteStorage();
  const settings = new WorkshopWikiAgentSettings({ storage } as never, {} as never);
  await expect(settings.readAgentSettings()).resolves.toEqual({ agent: null, providers: [] });

  database.exec(`INSERT INTO providers (provider, access, api_key_secret)
    VALUES ('anthropic', 'anthropic', 'WIKI_AGENT_KEY_ANTHROPIC')`);
  database.exec(`INSERT INTO agent (id, provider, model, sdk_revision)
    VALUES (1, 'anthropic', 'claude-opus-5-5', 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8')`);
  const rows = await settings.readAgentSettings();
  expect(rows.agent).toMatchObject({ max_steps: 200, prompt_timeout_minutes: 25 });
  expect(wikiAgentSettingsPolicy.decode(rows)).toMatchObject({
    kind: 'configured',
    settings: { maxSteps: 200, promptTimeoutMinutes: 25, provider: { apiKeySecret: 'WIKI_AGENT_KEY_ANTHROPIC' } },
  });
  // Script Review's policy reads neither this Agent's key secret nor its budget.
  expect(scriptReviewAgentSettingsPolicy.decode(rows)).toMatchObject({ kind: 'invalid' });
});
