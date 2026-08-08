import {
  copyFile,
  mkdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const CHARACTER_ROUTE = '/:version/characters/:name';
const CHARACTER_PATH_PATTERN = /^\/v\d+\/characters\/[^/]+$/u;

const prerenderRouteCodec = z.object({
  route: z.string(),
  path: z.string().optional(),
  status: z.string(),
  router: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
}).passthrough();

const prerenderManifestCodec = z.object({
  trailingSlash: z.boolean().optional(),
  routes: z.array(prerenderRouteCodec),
}).passthrough();

export interface MaterializePrerenderAssetsOptions {
  readonly projectRoot: string;
}

function decodeSafePathname(pathname: string): string {
  const decoded = decodeURIComponent(pathname);
  const segments = decoded.split('/').filter(Boolean);
  if (
    !decoded.startsWith('/')
    || segments.length === 0
    || segments.some((segment) => (
      segment === '.'
      || segment === '..'
      || segment.includes('/')
      || segment.includes('\\')
      || segment.includes('\0')
    ))
  ) {
    throw new Error(`Unsafe Vinext prerender pathname: ${pathname}`);
  }
  return segments.join('/');
}

function sourceArtifactPath(
  prerenderDirectory: string,
  pathname: string,
  suffix: '.html' | '.rsc',
  trailingSlash: boolean,
): string {
  const relativePath = pathname.replace(/^\//u, '');
  if (suffix === '.rsc') return join(prerenderDirectory, `${relativePath}.rsc`);
  return join(
    prerenderDirectory,
    trailingSlash ? relativePath : `${relativePath}.html`,
    trailingSlash ? 'index.html' : '',
  );
}

export async function materializePrerenderAssets({
  projectRoot,
}: MaterializePrerenderAssetsOptions): Promise<number> {
  const serverDirectory = resolve(projectRoot, 'dist/server');
  const prerenderDirectory = join(serverDirectory, 'prerendered-routes');
  const assetDirectory = resolve(projectRoot, 'dist/client/_daoyuan/prerender');
  const manifestBody = await readFile(
    join(serverDirectory, 'vinext-prerender.json'),
    'utf8',
  );
  const manifest = prerenderManifestCodec.parse(JSON.parse(manifestBody) as unknown);

  await rm(assetDirectory, { recursive: true, force: true });
  let materialized = 0;
  for (const route of manifest.routes) {
    const pathname = route.path ?? route.route;
    if (
      route.route !== CHARACTER_ROUTE
      || route.status !== 'rendered'
      || route.router !== 'app'
      || !CHARACTER_PATH_PATTERN.test(pathname)
    ) {
      continue;
    }

    const relativePath = decodeSafePathname(pathname);
    const destinationBase = join(assetDirectory, relativePath);
    await mkdir(dirname(destinationBase), { recursive: true });
    await Promise.all([
      copyFile(
        sourceArtifactPath(
          prerenderDirectory,
          pathname,
          '.html',
          manifest.trailingSlash ?? false,
        ),
        `${destinationBase}.html`,
      ),
      copyFile(
        sourceArtifactPath(
          prerenderDirectory,
          pathname,
          '.rsc',
          manifest.trailingSlash ?? false,
        ),
        `${destinationBase}.rsc`,
      ),
      writeFile(
        `${destinationBase}.headers.json`,
        `${JSON.stringify({
          schemaVersion: 1,
          pathname,
          headers: route.headers ?? {},
        })}\n`,
        'utf8',
      ),
    ]);
    materialized += 1;
  }

  if (materialized === 0) {
    throw new Error('Vinext emitted no canonical character prerender artifacts');
  }

  // Vinext beta.5 places these files under dist/server, so Wrangler's
  // no-bundle upload treats hundreds of megabytes of static pages as Worker
  // modules. The copies above are the deployment artifacts; keeping the
  // originals would exceed Cloudflare's Worker size limit.
  await rm(prerenderDirectory, { recursive: true, force: true });
  console.info(`Materialized ${materialized} canonical character routes as Cloudflare Assets.`);
  return materialized;
}

const projectRoot = resolve(import.meta.dirname, '../..');
if (
  process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void materializePrerenderAssets({ projectRoot }).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Prerender asset materialization failed');
    process.exitCode = 1;
  });
}
