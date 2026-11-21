import { readFile } from 'node:fs/promises';

import { parse as parseJsonc } from 'jsonc-parser';

/** Gateway IDs expected by the CLI for the Worker names in Wrangler. */
export async function expectedAgentGateways(agent: 'wiki' | 'script-review') {
  const config = parseJsonc(await readFile(new URL('../../wrangler.jsonc', import.meta.url), 'utf8')) as {
    name: string;
    env: Record<'preview' | 'production', { name: string }>;
  };
  return {
    production: `${config.env.production.name}-${agent}`,
    preview: `${config.env.preview.name}-${agent}`,
    development: `${config.name}-${agent}`,
  };
}
