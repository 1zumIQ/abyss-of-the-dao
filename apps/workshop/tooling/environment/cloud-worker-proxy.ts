import { fetch as miniflareFetch, PLUGINS } from 'miniflare';
import { EnvHttpProxyAgent } from 'undici';
import type { Plugin } from 'vite';

import { fallbackHttpsProxy, type DirectProbeOptions } from './cloud-proxy';

// Vite loads the replacement config before closing the previous server. The
// remote binding session and its Miniflare instance survive that transition.
const activeProxy = Symbol.for('@daoyuan/workshop/cloud-worker-proxy');
type ProxySession = { servers: number; close: () => Promise<void> };
const core: typeof PLUGINS.core & { [activeProxy]?: ProxySession } = PLUGINS.core;

/**
 * The Cloudflare Vite plugin creates two Miniflare instances. Workshop fetches
 * Redis and the Queue API itself, while Wrangler's ProxyWorker fetches the
 * current remote binding session. Vite exposes neither outboundService option.
 */
function installProxy(httpsProxy: string, noProxy: string): ProxySession {
  const dispatcher = new EnvHttpProxyAgent({ httpsProxy, httpProxy: '', noProxy, allowH2: false });
  const getServices = core.getServices;
  core.getServices = (context) => {
    const { config, dev } = context.options;
    if (config.name === 'daoyuan-workshop-local' || config.name === 'ProxyWorker') {
      dev.outboundService ??= {
        type: 'fetcher',
        // Leave redirects to workerd, which owns the caller's redirect policy.
        handler: (request) => miniflareFetch(request, { dispatcher, redirect: 'manual' }),
      };
    }
    return getServices(context);
  };
  return {
    servers: 0,
    close() {
      core.getServices = getServices;
      delete core[activeProxy];
      return dispatcher.destroy();
    },
  };
}

export function cloudWorkerProxy(
  environment: Readonly<Record<string, string | undefined>>,
  options: DirectProbeOptions = {},
): Plugin {
  let session: ProxySession | undefined;
  return {
    name: 'workshop-cloud-worker-proxy',
    apply: 'serve',
    enforce: 'pre',
    async configureServer(server) {
      const httpsProxy = await fallbackHttpsProxy(
        environment, { host: 'api.cloudflare.com', port: 443, protocol: 'tls' }, options,
      );
      if (!httpsProxy) return;

      const noProxy = environment.NO_PROXY ?? environment.no_proxy ?? 'localhost,127.0.0.1,::1';
      session = core[activeProxy] ??= installProxy(httpsProxy, noProxy);
      session.servers += 1;
      server.config.logger.info('Direct HTTPS is unavailable. Routing local Workshop Worker requests through the HTTPS proxy.');
    },
    async closeBundle() {
      if (!session) return;
      const current = session;
      session = undefined;
      current.servers -= 1;
      if (current.servers === 0) await current.close();
    },
  };
}
