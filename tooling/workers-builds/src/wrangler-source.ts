import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse as parseJsonc, type ParseError } from 'jsonc-parser';
import * as z from 'zod';

const sourceSchema = z.looseObject({
  env: z.record(z.string(), z.looseObject({})).optional(),
});
type WranglerSource = z.infer<typeof sourceSchema>;

export function readWranglerSource(projectRoot: string): WranglerSource {
  const path = resolve(projectRoot, 'wrangler.jsonc');
  const errors: ParseError[] = [];
  const source: unknown = parseJsonc(readFileSync(path, 'utf8'), errors, { allowTrailingComma: true });
  const parsed = sourceSchema.safeParse(source);
  if (errors.length || !parsed.success) throw new Error(`Invalid Wrangler configuration: ${path}`);
  return parsed.data;
}

/**
 * Replace the host in place. Returning another routes array from the Cloudflare
 * Vite config callback appends the example routes to the deployed routes.
 */
export function setPreviewRouteHost(
  routes: readonly (string | { pattern: string })[] | undefined,
  origin: string,
): string {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.hostname === 'daoyuan.mayuworld.com') {
    throw new Error('Expected a bare Preview HTTPS origin.');
  }
  if (!routes?.length) throw new Error('Missing Preview route templates.');
  for (const route of routes) {
    if (typeof route === 'string' || !/^preview\.example\.com(?:\/|$)/u.test(route.pattern)) {
      throw new Error('Unexpected Preview route template.');
    }
    route.pattern = url.hostname + route.pattern.slice('preview.example.com'.length);
  }
  return url.hostname;
}

/** Deployed targets select named environments; a top-level Production config needs no --env. */
export function wranglerTargetEnvironment(config: WranglerSource, target: 'preview' | 'production'): string {
  return target === 'production' && !config.env?.production ? '' : target;
}

export function wranglerWorkerName(config: WranglerSource, environment: string): string {
  const name = (environment ? config.env?.[environment] : config)?.name;
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error(`Wrangler configuration does not name the ${environment || 'top-level'} Worker`);
  }
  return name;
}

export function readWranglerWorkerNames(projectRoot: string): Readonly<{ production: string; preview?: string }> {
  const config = readWranglerSource(projectRoot);
  return {
    production: wranglerWorkerName(config, wranglerTargetEnvironment(config, 'production')),
    ...(config.env?.preview ? { preview: wranglerWorkerName(config, 'preview') } : {}),
  };
}
