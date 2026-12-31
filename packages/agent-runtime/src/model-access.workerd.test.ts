import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, expect, it } from 'vitest';

// A JavaScript mock cannot reproduce Workers RPC property dispatch on secret.get.
const worker = `
import { agentCredentialAvailable, agentProviderKey } from './model-access';

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const prefix = path === '/missing-store' ? 'UNSET_KEY_'
      : path === '/wiki' ? 'WIKI_AGENT_KEY_' : 'SCRIPT_REVIEW_AGENT_KEY_';
    const access = { keySecretPrefix: prefix };
    const provider = { access: 'openai-responses', apiKeySecret: prefix + (path === '/missing' ? 'MISSING' : 'TEST') };
    return Response.json({
      available: await agentCredentialAvailable(env, access, provider),
      matches: (await agentProviderKey(env, access, provider)) === (path === '/wiki' ? 'wiki-value' : 'review-value'),
    });
  },
};
`;

let runtime: Miniflare;

beforeAll(async () => {
  const bundle = await build({
    bundle: true, platform: 'browser', format: 'esm', write: false,
    conditions: ['workerd', 'worker', 'react-server'],
    stdin: { contents: worker, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  });
  runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundle.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
    secretsStoreSecrets: {
      SCRIPT_REVIEW_AGENT_KEYS: { store_id: 'local', secret_name: 'REVIEW' },
      UNSET_KEYS: { store_id: 'local', secret_name: 'MISSING' },
      WIKI_AGENT_KEYS: { store_id: 'local', secret_name: 'WIKI' },
    },
  }));
  const review = await runtime.getSecretsStoreSecretAPI('SCRIPT_REVIEW_AGENT_KEYS');
  await review().create(JSON.stringify({ SCRIPT_REVIEW_AGENT_KEY_TEST: 'review-value' }));
  const wiki = await runtime.getSecretsStoreSecretAPI('WIKI_AGENT_KEYS');
  await wiki().create(JSON.stringify({ WIKI_AGENT_KEY_TEST: 'wiki-value' }));
}, 60_000);

afterAll(async () => {
  await runtime?.dispose();
});

it.each(['review', 'wiki'])('reads the %s credential through its Secrets Store RPC binding', async (task) => {
  const response = await runtime.dispatchFetch(`http://probe/${task}`);
  expect(await response.json()).toEqual({ available: true, matches: true });
});

it.each(['missing', 'missing-store'])('reports %s as unconfigured', async (path) => {
  const response = await runtime.dispatchFetch(`http://probe/${path}`);
  expect(await response.json()).toEqual({ available: false, matches: false });
});
