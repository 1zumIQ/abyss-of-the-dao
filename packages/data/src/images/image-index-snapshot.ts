import { isDeepStrictEqual } from 'node:util';

import { imageIndexSchemaV2 } from '@daoyuan/content/images';

/**
 * The upstream ImageIndex v2 snapshot a series' `images.json` preserves, and
 * how a candidate snapshot differs from it. Source URLs are compared
 * separately from entities: only new URLs can require managed-image work,
 * which `daoyuan assets images sync` performs as its own explicit step.
 */
const IMAGE_INDEX_UPSTREAM = Object.freeze({
  repository: 'YttriumCarbide/Daoyuan',
  path: 'images.json',
});

export function upstreamImageIndexUrl(revision: string): string {
  if (!/^[0-9a-f]{40}$/u.test(revision)) throw new Error(`Upstream ImageIndex revision must be a full commit SHA: ${revision}`);
  return `https://raw.githubusercontent.com/${IMAGE_INDEX_UPSTREAM.repository}/${revision}/${IMAGE_INDEX_UPSTREAM.path}`;
}

export type ImageIndexSnapshotComparison = Readonly<{
  identical: boolean;
  entities: Readonly<{ added: readonly string[]; removed: readonly string[]; changed: readonly string[] }>;
  sourceUrls: Readonly<{ added: readonly string[]; removed: readonly string[] }>;
  entityCount: number;
}>;

function collectUrls(value: unknown, urls: Set<string>): Set<string> {
  if (typeof value === 'string') {
    if (/^https?:\/\//u.test(value)) urls.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, urls);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectUrls(item, urls);
  }
  return urls;
}

function decode(bytes: Uint8Array, label: string) {
  const parsed = imageIndexSchemaV2.safeParse(JSON.parse(Buffer.from(bytes).toString('utf8')));
  if (!parsed.success) throw new Error(`${label} is not a valid ImageIndex v2: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  return parsed.data;
}

/** Compares a candidate snapshot with the current one (absent for a new series). */
export function compareImageIndexSnapshots(current: Uint8Array | null, next: Uint8Array): ImageIndexSnapshotComparison {
  const after = decode(next, 'Candidate ImageIndex');
  const before = current ? decode(current, 'Current ImageIndex') : { data: { entities: {} } };
  const beforeEntities: Readonly<Record<string, unknown>> = before.data.entities;
  const afterEntities: Readonly<Record<string, unknown>> = after.data.entities;
  const names = [...new Set([...Object.keys(beforeEntities), ...Object.keys(afterEntities)])].sort();
  const beforeUrls = collectUrls(beforeEntities, new Set());
  const afterUrls = collectUrls(afterEntities, new Set());
  return {
    identical: current !== null && Buffer.compare(current, next) === 0,
    entities: {
      added: names.filter((name) => !Object.hasOwn(beforeEntities, name)),
      removed: names.filter((name) => !Object.hasOwn(afterEntities, name)),
      changed: names.filter((name) => Object.hasOwn(beforeEntities, name) && Object.hasOwn(afterEntities, name)
        && !isDeepStrictEqual(beforeEntities[name], afterEntities[name])),
    },
    sourceUrls: {
      added: [...afterUrls].filter((url) => !beforeUrls.has(url)).sort(),
      removed: [...beforeUrls].filter((url) => !afterUrls.has(url)).sort(),
    },
    entityCount: names.filter((name) => Object.hasOwn(afterEntities, name)).length,
  };
}
