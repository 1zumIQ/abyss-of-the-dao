import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';

import { WorkshopScriptReviewSettings } from './script-review-settings';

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

it('creates its tables with defaults and reads the operator-edited rows undecoded', async () => {
  const { database, storage } = sqliteStorage();
  const settings = new WorkshopScriptReviewSettings({ storage, waitUntil: () => undefined } as never, {} as never);
  await expect(settings.readAgentSettings()).resolves.toEqual({ agent: null, providers: [] });

  // Operators insert rows directly, as the Cloudflare data studio does.
  database.exec(`INSERT INTO providers (provider, access, api_key_secret)
    VALUES ('anthropic', 'anthropic', 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC')`);
  database.exec(`INSERT INTO agent (id, provider, model, effort, sdk_revision)
    VALUES (1, 'anthropic', 'claude-opus-5-5', 'high', 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8')`);
  const rows = await settings.readAgentSettings();
  expect(rows).toEqual({
    agent: {
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      effort: 'high',
      max_steps: 80,
      prompt_timeout_minutes: 30,
      sdk_revision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
    },
    providers: [{
      provider: 'anthropic',
      access: 'anthropic',
      base_url: null,
      api_key_secret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC',
      gateway: null,
    }],
  });
  expect(scriptReviewAgentSettingsPolicy.decode(rows)).toMatchObject({ kind: 'configured' });

  // The table keeps one agent row; access methods are Script Review's to validate on every read.
  expect(() => database.exec(`INSERT INTO agent (id, provider, model) VALUES (2, 'anthropic', 'x')`)).toThrow();
  database.exec(`INSERT INTO providers (provider, access) VALUES ('other', 'ftp')`);
  database.exec(`UPDATE agent SET provider = 'other'`);
  expect(scriptReviewAgentSettingsPolicy.decode(await settings.readAgentSettings())).toMatchObject({ kind: 'invalid' });
  database.exec(`UPDATE agent SET provider = 'anthropic'`);
  database.exec(`DELETE FROM providers WHERE provider = 'other'`);
  // Constructing it again keeps the rows.
  new WorkshopScriptReviewSettings({ storage, waitUntil: () => undefined } as never, {} as never);
  await expect(settings.readAgentSettings()).resolves.toEqual(rows);
});
