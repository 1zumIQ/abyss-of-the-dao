import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { monorepoRoot } from '@daoyuan/data/paths';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';

import { parseAssetOriginConfig } from '@/platform/assets/config';

import { WIKI_CATALOG_RESPONSE_MAX_BYTES } from '@/shared/catalog/projection-contracts';
import type { ModalAssetsManifest } from '@/features/modal/assets/contracts';
import {
  generateModalCatalogAssets,
  type MaterializedModalCatalogAsset,
} from '@/features/modal/assets/generate';

const modalAssetTargetRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/catalog-modal'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/catalog-modal'),
] as const;
const retiredModalDescriptorRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/modal-descriptor'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/modal-descriptor'),
] as const;
const modalAssetsManifestTarget = path.resolve(
  monorepoRoot, 'apps/wiki',
  process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST ?? 'src/features/modal/assets/generated/manifest.ts',
);

function targetPathForAsset(
  root: string,
  pathname: string,
  namespace: string,
): string {
  if (!pathname.startsWith(namespace)) {
    throw new Error(`Invalid modal Catalog asset path: ${pathname}`);
  }
  const relativePath = pathname.slice(namespace.length);
  const targetPath = path.resolve(root, relativePath);
  if (!targetPath.startsWith(`${path.resolve(root)}${path.sep}`)) {
    throw new Error(`Modal Catalog asset escaped its target root: ${pathname}`);
  }
  return targetPath;
}

export function materializeModalCatalogAssets(
  assets: readonly MaterializedModalCatalogAsset[],
  targetRoots: readonly string[] = modalAssetTargetRoots,
): void {
  materializeAssets(assets, '/_daoyuan/catalog-modal/', targetRoots);
}

export function removeRetiredModalDescriptorAssets(
  targetRoots: readonly string[] = retiredModalDescriptorRoots,
): void {
  for (const targetRoot of targetRoots) {
    fs.rmSync(targetRoot, { force: true, recursive: true });
  }
}

const CHARACTER_PATH_PATTERN = /^\/_daoyuan\/catalog-modal\/(v\d+)\/characters\/(\d+)\.([a-f0-9]{64})\.json$/u;
const LINKS_PATH_PATTERN = /^\/_daoyuan\/catalog-modal\/(v\d+)\/links\.([a-f0-9]{64})\.json$/u;

export function materializeModalAssetsManifest(
  manifest: ModalAssetsManifest,
  targetPath: string = modalAssetsManifestTarget,
): void {
  // Canonicalize for stable key order, then compact repeated version tuples
  // and content-addressed asset references so regenerations stay small and
  // produce one-line-per-entry trackable diffs.
  const canonical = JSON.parse(canonicalizeJson(manifest)) as ModalAssetsManifest;
  const versionLists = new Map<string, string>();
  const versionListDecls: string[] = [];

  function versionListRef(versions: readonly string[]): string {
    const key = JSON.stringify(versions);
    let name = versionLists.get(key);
    if (name === undefined) {
      name = `v${versionLists.size}`;
      versionLists.set(key, name);
      versionListDecls.push(`const ${name}: ModalVersionKey[] = ${key};`);
    }
    return name;
  }

  let usesCharRef = false;
  let usesLinksRef = false;

  function renderReference(ref: ModalAssetsManifest['versions'][keyof ModalAssetsManifest['versions']]['linksAsset']): string {
    const charMatch = CHARACTER_PATH_PATTERN.exec(ref.pathname);
    if (charMatch && charMatch[1] === ref.identity.sourceVersion && ref.identity.revision === `sha256:${charMatch[3]}`) {
      usesCharRef = true;
      return `c(${JSON.stringify(charMatch[1])}, ${charMatch[2]}, ${JSON.stringify(charMatch[3])})`;
    }
    const linksMatch = LINKS_PATH_PATTERN.exec(ref.pathname);
    if (linksMatch && linksMatch[1] === ref.identity.sourceVersion && ref.identity.revision === `sha256:${linksMatch[2]}`) {
      usesLinksRef = true;
      return `l(${JSON.stringify(linksMatch[1])}, ${JSON.stringify(linksMatch[2])})`;
    }
    return JSON.stringify(ref);
  }

  const routeLines = Object.entries(canonical.routes).map(
    ([routeName, route]) => (
      `    ${JSON.stringify(routeName)}: { canonicalName: ${JSON.stringify(route.canonicalName)}, versionsWithCharacter: ${versionListRef(route.versionsWithCharacter)} },`
    ),
  );

  const versionLines: string[] = [];
  for (const [version, bucket] of Object.entries(canonical.versions)) {
    const aliasEntries = Object.entries(bucket.aliases).map(
      ([alias, canonicalName]) => `        ${JSON.stringify(alias)}: ${JSON.stringify(canonicalName)},`,
    );
    const charEntries = Object.entries(bucket.characters).map(
      ([canonicalName, ref]) => `        ${JSON.stringify(canonicalName)}: ${renderReference(ref)},`,
    );
    versionLines.push(`    ${JSON.stringify(version)}: {`);
    versionLines.push(aliasEntries.length > 0 ? '      aliases: {' : '      aliases: {},');
    if (aliasEntries.length > 0) {
      versionLines.push(...aliasEntries);
      versionLines.push('      },');
    }
    versionLines.push(charEntries.length > 0 ? '      characters: {' : '      characters: {},');
    if (charEntries.length > 0) {
      versionLines.push(...charEntries);
      versionLines.push('      },');
    }
    versionLines.push(`      linksAsset: ${renderReference(bucket.linksAsset)},`);
    versionLines.push('    },');
  }

  const helperLines: string[] = [];
  if (usesCharRef || usesLinksRef || versionListDecls.length > 0) {
    helperLines.push("type ModalVersionKey = ModalAssetsManifest['versions'][keyof ModalAssetsManifest['versions']]['linksAsset']['identity']['sourceVersion'];");
  }
  if (usesCharRef) {
    helperLines.push(
      'function c<V extends ModalVersionKey>(version: V, id: number, digest: string) {',
      '  return { identity: { revision: `sha256:${digest}` as const, sourceVersion: version }, pathname: `/_daoyuan/catalog-modal/${version}/characters/${id}.${digest}.json` };',
      '}',
    );
  }
  if (usesLinksRef) {
    helperLines.push(
      'function l<V extends ModalVersionKey>(version: V, digest: string) {',
      '  return { identity: { revision: `sha256:${digest}` as const, sourceVersion: version }, pathname: `/_daoyuan/catalog-modal/${version}/links.${digest}.json` };',
      '}',
    );
  }

  const source = [
    '// Generated by tooling/build/catalog/sync-modal-assets.ts. Do not edit.',
    "import 'server-only';",
    '',
    "import type { ModalAssetsManifest } from '@/features/modal/assets/contracts';",
    ...(helperLines.length > 0 ? ['', ...helperLines] : []),
    ...(versionListDecls.length > 0 ? ['', ...versionListDecls] : []),
    '',
    'export const modalAssetsManifest: ModalAssetsManifest = {',
    ...(routeLines.length > 0 ? ['  routes: {', ...routeLines, '  },'] : ['  routes: {},']),
    `  schemaVersion: ${canonical.schemaVersion},`,
    ...(versionLines.length > 0 ? ['  versions: {', ...versionLines, '  },'] : ['  versions: {},']),
    '};',
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, source, 'utf8');
}

function materializeAssets(
  assets: readonly MaterializedModalCatalogAsset[],
  namespace: string,
  targetRoots: readonly string[],
): void {
  const pathnames = new Set<string>();
  for (const asset of assets) {
    if (pathnames.has(asset.pathname)) {
      throw new Error(`Duplicate modal Catalog asset path: ${asset.pathname}`);
    }
    pathnames.add(asset.pathname);
    if (Buffer.byteLength(asset.body, 'utf8') > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
      throw new Error(`Modal Catalog asset exceeds the browser response budget: ${asset.pathname}`);
    }
    JSON.parse(asset.body) as unknown;
  }

  for (const targetRoot of targetRoots) {
    fs.rmSync(targetRoot, { force: true, recursive: true });
    for (const asset of assets) {
      const targetPath = targetPathForAsset(
        targetRoot,
        asset.pathname,
        namespace,
      );
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, asset.body, 'utf8');
    }
  }
}

/** The asset origin of the Cloudflare Wiki build; generated assets embed it. */
export function resolveModalAssetOrigin(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (resolvePlatformProvider(environment, 'DAOYUAN_WIKI_PLATFORM_PROVIDER') !== 'cloudflare') {
    throw new Error('Wiki Cloudflare provider selection is required');
  }
  return parseAssetOriginConfig(environment, 'DAOYUAN_ASSET_ORIGIN').origin;
}

async function syncModalCatalogAssets(
): Promise<void> {
  const { assets, manifest } = await generateModalCatalogAssets({ assetOrigin: resolveModalAssetOrigin() });
  removeRetiredModalDescriptorAssets();
  materializeModalCatalogAssets(assets);
  materializeModalAssetsManifest(manifest);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await syncModalCatalogAssets();
}
