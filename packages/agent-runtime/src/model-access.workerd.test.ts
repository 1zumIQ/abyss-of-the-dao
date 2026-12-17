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
    const prefix = path === '/wiki' ? 'WIKI_AGENT_KEY_' : 'SCRIPT_REVIEW_AGENT_KEY_';
    const access = { keySecretPrefix: prefix };
    const provider = { access: 'openai-responses', apiKeySecret: prefix + (path === '/missing' ? 'MISSING' : 'TEST') };
    return Response.json({
      available: await agentCredentialAvailable(env, access, provider),
      matches: (await agentProviderKey(env, access, provider)) === 'test-value',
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
  const secret = { store_id: 'local', secret_name: 'SCRIPT_REVIEW_AGENT_KEY_TEST' };
  runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundle.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
    secretsStoreSecrets: {
      SCRIPT_REVIEW_AGENT_KEY_TEST: secret,
      WIKI_AGENT_KEY_TEST: secret,
      SCRIPT_REVIEW_AGENT_KEY_MISSING: { store_id: 'local', secret_name: 'MISSING' },
    },
  }));
  const admin = await runtime.getSecretsStoreSecretAPI('SCRIPT_REVIEW_AGENT_KEY_TEST');
  await admin().create('test-value');
}, 60_000);

afterAll(async () => {
  await runtime?.dispose();
});

it.each(['review', 'wiki'])('reads the %s credential through its Secrets Store RPC binding', async (task) => {
  const response = await runtime.dispatchFetch(`http://probe/${task}`);
  expect(await response.json()).toEqual({ available: true, matches: true });
});

it('reports an absent Secrets Store entry as unconfigured', async () => {
  const response = await runtime.dispatchFetch('http://probe/missing');
  expect(await response.json()).toEqual({ available: false, matches: false });
});
