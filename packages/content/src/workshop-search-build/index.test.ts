import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import { workshopSearchArtifactPolicy, workshopSearchDocumentsCodec, workshopSearchManifestCodec } from '@daoyuan/content/workshop-search';
import { CATALOG_SEARCH_LIMITS, type CatalogSearchScopeDescriptor } from '@daoyuan/search/contracts';
import { decodeCatalogSearchManifestResource } from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  buildWorkshopSearch,
  type WorkshopSearchArtifact,
  type WorkshopSearchEntry,
} from './index';
import { runPromise } from '@daoyuan/effect-kit/run';

const character = 'workshop:01a04d3f-43fe-73fc-bd69-390b062cee25' as const;
const lore = 'workshop:01a1972a-57bc-7000-8000-000000000001' as const;
const entries: WorkshopSearchEntry[] = [
  {
    id: character, kind: 'character', title: '魏无羡', aliases: ['夷陵老祖'], keywords: ['云梦'],
    summary: '云梦江氏弟子。', facets: { realm: '金丹' }, extras: { 修炼法门: '鬼道' },
  },
  {
    id: lore, kind: 'lore', title: '乱葬岗', aliases: [], keywords: ['夷陵'],
    summary: '怨气聚集之地。', category: '地理',
  },
];
const utf8 = new TextEncoder();

async function collectSearch(
  entries: readonly WorkshopSearchEntry[],
  previous: Readonly<Record<string, CatalogSearchScopeDescriptor>> = {},
) {
  const written: WorkshopSearchArtifact[] = [];
  const search = await buildWorkshopSearch(entries, previous, async (artifacts) => { written.push(...artifacts); });
  return { ...search, written };
}

describe('buildWorkshopSearch', () => {
  it('splits a kind beyond the document count limit and reuses untouched leaves', async () => {
    const many = Array.from({ length: CATALOG_SEARCH_LIMITS.documentsPerScope + 1 }, (_, index) => ({
      ...entries[1]!, title: 'Entry', aliases: [], keywords: [], summary: 'Text', category: undefined,
      id: `workshop:01a1972a-57bc-7000-8000-${index.toString(16).padStart(12, '0')}` as const,
    }));
    const first = await collectSearch(many);
    const { scopes } = workshopSearchManifestCodec.decodeJson(first.manifest).data;
    const leaves = Object.entries(scopes).filter(([name]) => name.startsWith('lore-'));
    expect(leaves.reduce((total, [, leaf]) => total + leaf.documentCount, 0)).toBe(many.length);
    const changed = [{ ...many[0]!, title: 'Edited' }, ...many.slice(1)];
    const second = await collectSearch(changed, scopes);
    const hash = createHash('sha256').update(`lore:${many[0]!.id}`).digest();
    const bits = [...hash].map((byte) => byte.toString(2).padStart(8, '0')).join('');
    const [changedScope] = leaves.find(([name]) => bits.startsWith(name.slice('lore-'.length)))!;
    expect(second.written.map(({ scope }) => scope)).toEqual([changedScope, changedScope]);
    expect(second.artifacts.filter(({ scope }) => scope !== changedScope))
      .toEqual(first.artifacts.filter(({ scope }) => scope !== changedScope));
  });

  it('reads the retained production v1 bytes and re-emits them for the same unpartitioned data', async () => {
    // Captured from the f1326c0b3 publisher for two empty root indexes.
    const bytes = readFileSync(new URL('./fixtures/manifest-v1.json', import.meta.url), 'utf8');
    const revision = 'sha256:7d1ce5df51ac8aaf55ad4d39a846b8615832373a6f53f9d318ee28eafc9f8ca6';
    const verified = await runPromise(decodeCatalogSearchManifestResource(
      WORKSHOP_SEARCH_SOURCE, revision, utf8.encode(bytes), workshopSearchArtifactPolicy,
    ));
    expect(verified.manifest.data.scopes.characters?.documentCount).toBe(0);
    expect((await collectSearch([])).manifest).toBe(bytes);
  });

  it('splits a pair below the hard limit while keeping each larger-than-target document searchable', async () => {
    const summary = `start${' '.repeat(180 * 1024)}end`;
    const first = { ...entries[0]!, summary };
    const second = { ...first, id: 'workshop:01a1972a-57bc-7000-8000-000000000002' as const };
    const search = await collectSearch([first, second]);
    const leaves = search.written.filter(({ scope, kind }) => scope.startsWith('characters-') && kind === 'documents');
    const keys = leaves.map(({ bytes }) => (
      workshopSearchDocumentsCodec.decodeJson(bytes).data.documents.map(({ key }) => key)
    ));
    expect(new Set(keys)).toEqual(new Set([[`character:${first.id}`], [`character:${second.id}`]]));
  });

  it('aborts publication at the first rejected artifact write', async () => {
    const failure = new Error('Store offline');
    const attempted: string[] = [];
    const build = buildWorkshopSearch(entries, {}, async (artifacts) => {
      attempted.push(...artifacts.map(({ scope }) => scope));
      throw failure;
    });
    await expect(build).rejects.toBe(failure);
    expect(new Set(attempted).size).toBe(1);
  });

  it('hashes the emitted documents of each kind and excludes entry bodies', async () => {
    const characterWithBody = { ...entries[0]!, body: '擅长吹笛。' };
    const built = await collectSearch([characterWithBody, entries[1]!]);
    const { manifest } = await runPromise(decodeCatalogSearchManifestResource(
      WORKSHOP_SEARCH_SOURCE, built.searchRevision, utf8.encode(built.manifest), workshopSearchArtifactPolicy,
    ));
    for (const [scope, key] of [['characters', `character:${character}`], ['lore', `lore:${lore}`]] as const) {
      const descriptor = manifest.data.scopes[scope]!;
      const payload = built.written.find((item) => item.scope === scope && item.kind === 'documents')!.bytes;
      const { documents } = workshopSearchDocumentsCodec.decodeJson(payload).data;
      expect(documents.map((doc) => doc.key)).toEqual([key]);
      expect(payload).not.toContain(characterWithBody.body);
      const digest = createHash('sha256').update(canonicalizeJson(documents)).digest('hex');
      expect(descriptor.documentSetHash).toBe(`sha256:${digest}`);
    }
  });

  it('publishes identical bytes when two characters arrive in reverse order', async () => {
    const another = { ...entries[0]!, id: 'workshop:01a1972a-57bc-7000-8000-000000000002' as const };
    const forward = [another, ...entries];
    expect(await collectSearch(forward)).toEqual(await collectSearch([...forward].reverse()));
  });

  it('publishes identical bytes whatever order a character\'s extras arrive in', async () => {
    const [character] = entries;
    // PostgreSQL's JSONB orders keys by length, canonical JSON by code unit.
    const byLength = { ...character!, extras: { 灵根: '木', 境界修为: '筑基' } };
    const byCodeUnit = { ...character!, extras: { 境界修为: '筑基', 灵根: '木' } };

    const left = await collectSearch([byLength, entries[1]!]);
    const right = await collectSearch([byCodeUnit, entries[1]!]);

    expect(left.manifest).toBe(right.manifest);
    expect(left.artifacts).toEqual(right.artifacts);
  });

  it('builds an empty scope', async () => {
    const built = await collectSearch(entries.slice(0, 1));
    expect(workshopSearchManifestCodec.decodeJson(built.manifest).data.scopes.lore?.documentCount).toBe(0);
  });
});
