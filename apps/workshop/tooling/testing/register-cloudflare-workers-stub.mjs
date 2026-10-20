// Node-hosted Workshop fixtures load Cloudflare provider leaves outside
// Workers. Resolve the Workers runtime module to the stub Vitest also uses.
import { register } from 'node:module';

register('./cloudflare-workers-stub-hooks.mjs', import.meta.url);
