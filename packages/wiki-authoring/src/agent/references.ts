import 'server-only';

import { AGENT_SANDBOX_SDK_ROOT } from '@daoyuan/agent-runtime/sandbox';

import semver from 'semver';
import * as z from 'zod';

import type { WikiEntryCitation, WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import { WIKI_ENTRY_KINDS, builtinWikiDatasetId, builtinWikiEntryId, builtinWikiEntryNumber, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

import { WIKI_SDK_REFERENCE_ROOT } from './sdk';

/**
 * The builtin reference tree of the Wiki SDK: one Markdown file per builtin
 * entry, by game version and kind, with two indexes. The monorepo writes the
 * tree into an SDK checkout from the builtin Datasets it produces; a run reads
 * it from the SDK commit its settings select and never from the Wiki or KV.
 *
 *   references/builtin/INDEX.md              how the tree is organized
 *   references/builtin/index.json            which entries it holds
 *   references/builtin/v54/INDEX.md          the entries of one version
 *   references/builtin/v54/characters/42.md
 *   references/builtin/v54/lore/0.md
 */

const DIRECTORY_OF_KIND = Object.freeze({ character: 'characters', lore: 'lore' } as const satisfies Record<WikiEntryKind, string>);

/** A version key as a path segment and a Dataset ID suffix. */
const VERSION_PATTERN = '[a-z0-9][a-z0-9.-]{0,31}';
const versionSchema = z.string().regex(new RegExp(`^${VERSION_PATTERN}$`, 'u'));
const numbersSchema = z.array(z.number().int().nonnegative());

/** `references/builtin/index.json`. Its shape is part of the SDK contract. */
const wikiReferenceIndexSchema = z.object({
  versions: z.array(z.object({
    version: versionSchema,
    /** The exact core versions of the game cards this catalog version describes. */
    coreVersions: z.array(z.string().min(1)),
    characters: numbersSchema,
    lore: numbersSchema,
  })).min(1),
});

export type WikiReferenceIndex = z.infer<typeof wikiReferenceIndexSchema>;

/** The index of a reference tree, or `null` when the text is not one. */
export function parseWikiReferenceIndex(text: string): WikiReferenceIndex | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = wikiReferenceIndexSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A reference file's path under the tree's root. */
function referencePath(version: string, kind: WikiEntryKind, number: number): string {
  return `${version}/${DIRECTORY_OF_KIND[kind]}/${number}.md`;
}

const REFERENCE_PATH_PATTERN = new RegExp(
  `^(${VERSION_PATTERN})/(${Object.values(DIRECTORY_OF_KIND).join('|')})/(0|[1-9][0-9]{0,8})\\.md$`,
  'u',
);

/**
 * The entry a reference file stands for, as a document cites it, or `null`
 * when the tree holds no such file. The path is given under the tree's root;
 * the repository path and the sandbox path of the same file are accepted too.
 */
export function resolveWikiBuiltinCitation(index: WikiReferenceIndex, reference: string): WikiEntryCitation | null {
  const marker = `${WIKI_SDK_REFERENCE_ROOT}/`;
  const at = reference.lastIndexOf(marker);
  const match = REFERENCE_PATH_PATTERN.exec(at === -1 ? reference : reference.slice(at + marker.length));
  if (match === null) return null;
  const [, version, directory, digits] = match;
  const entryKind = WIKI_ENTRY_KINDS.find((kind) => DIRECTORY_OF_KIND[kind] === directory)!;
  const number = Number(digits);
  const bundled = index.versions.find((candidate) => candidate.version === version);
  if (bundled === undefined || !bundled[DIRECTORY_OF_KIND[entryKind]].includes(number)) return null;
  return { kind: 'entry', datasetId: builtinWikiDatasetId(bundled.version), id: builtinWikiEntryId(number), entryKind };
}

/**
 * The bundled version a release is written against: the newest one whose game
 * card satisfies the release's dependency on the game core, or the newest
 * bundled one when the release names no core range or none satisfies it.
 * Versions are listed oldest first.
 */
export function wikiReferenceVersionFor(index: WikiReferenceIndex, coreRange: string | null): string {
  const range = coreRange === null ? null : semver.validRange(coreRange);
  if (range !== null) {
    const satisfying = index.versions.filter(({ coreVersions }) => (
      coreVersions.some((coreVersion) => semver.satisfies(coreVersion, range))
    )).at(-1);
    if (satisfying !== undefined) return satisfying.version;
  }
  return index.versions.at(-1)!.version;
}

/** One game version's builtin documents, as the reference tree takes them. */
export type WikiBuiltinReferenceVersion = Readonly<{
  version: string;
  coreVersions: readonly string[];
  documents: readonly WikiEntryDocument[];
}>;

function numberOf(document: WikiEntryDocument): number {
  const number = builtinWikiEntryNumber(document.id);
  if (number === null) throw new Error(`${document.id} is not a builtin Wiki entry`);
  return number;
}

/** Front matter whose values are JSON, which every YAML reader takes as written. */
function frontMatter(fields: readonly (readonly [string, unknown])[]): string {
  return [
    '---',
    ...fields.flatMap(([name, value]) => (
      value === undefined || (Array.isArray(value) && value.length === 0) ? [] : [`${name}: ${JSON.stringify(value)}`]
    )),
    '---',
  ].join('\n');
}

/** One builtin entry as its reference file. */
function renderReference(version: string, document: WikiEntryDocument): string {
  const classification: (readonly [string, unknown])[] = document.kind === 'character'
    ? WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, document.facets[field]] as const)
    : [['category', document.category]];
  return [
    frontMatter([
      ['dataset', builtinWikiDatasetId(version)],
      ['id', document.id],
      ['kind', document.kind],
      ['title', document.title],
      ['aliases', document.aliases],
      ['keywords', document.keywords],
      ...classification,
    ]),
    '',
    `# ${document.title}`,
    '',
    '## Summary',
    '',
    document.summary.trim() === '' ? '(none)' : document.summary.trim(),
    '',
    '## Text',
    '',
    document.body.trim(),
    '',
  ].join('\n');
}

/** One line of a version's index: the file, the title and what tells same-name entries apart. */
function indexLine(version: string, document: WikiEntryDocument): string {
  const path = [AGENT_SANDBOX_SDK_ROOT, WIKI_SDK_REFERENCE_ROOT, referencePath(version, document.kind, numberOf(document))].join('/');
  const detail = document.kind === 'character'
    ? [...document.aliases, ...WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => document.facets[field] ?? [])]
    : document.keywords;
  return `- ${path} | ${document.title}${detail.length === 0 ? '' : ` | ${detail.join(', ')}`}`;
}

function renderVersionIndex({ version, coreVersions, documents }: WikiBuiltinReferenceVersion): string {
  const characters = documents.filter((document) => document.kind === 'character');
  const lore = documents.filter((document) => document.kind === 'lore');
  const categories = [...new Set(lore.map(({ category }) => category))];
  return [
    `# Builtin entries of ${version}`,
    '',
    `Game core ${coreVersions.join(', ') || '(unregistered)'}. Each line: file | title | aliases and facets, or keys.`,
    '',
    `## Characters (${characters.length})`,
    '',
    ...characters.map((document) => indexLine(version, document)),
    '',
    ...categories.flatMap((category) => {
      const entries = lore.filter((document) => document.category === category);
      return [`## Lore: ${category} (${entries.length})`, '', ...entries.map((document) => indexLine(version, document)), ''];
    }),
  ].join('\n');
}

function renderGuide(versions: readonly WikiBuiltinReferenceVersion[]): string {
  return [
    '# Builtin reference',
    '',
    'This snapshot contains the game\'s builtin Wiki entries, one Markdown file per entry.',
    'The files and indexes are generated together.',
    '',
    '## Layout',
    '',
    '```text',
    '<version>/INDEX.md            every entry of the version: file | title | aliases and facets, or keys',
    '<version>/characters/<n>.md   one character',
    '<version>/lore/<n>.md         one Lore entry',
    'index.json                    the same inventory for programs',
    '```',
    '',
    'A file starts with front matter (`dataset`, `id`, `kind`, `title`, `aliases` or `keywords`, then the',
    'character facets or the Lore `category`), followed by `## Summary` and `## Text`. Character and Lore',
    'numbers are separate: `characters/42.md` and `lore/42.md` are different entries.',
    '',
    '## Versions',
    '',
    ...versions.map(({ version, coreVersions, documents }) => (
      `- ${version}: game core ${coreVersions.join(', ') || '(unregistered)'}; `
        + `${documents.filter(({ kind }) => kind === 'character').length} characters, `
        + `${documents.filter(({ kind }) => kind === 'lore').length} Lore entries`
    )),
    '',
  ].join('\n');
}

/**
 * The whole reference tree, as files under its root. The same documents give
 * the same bytes, so an unchanged catalog leaves an SDK checkout unchanged.
 */
export function wikiBuiltinReferenceTree(
  versions: readonly WikiBuiltinReferenceVersion[],
): readonly Readonly<{ path: string; content: string }>[] {
  if (versions.length === 0) throw new Error('A reference tree holds at least one version');
  const ordered = versions.map((version) => ({
    ...version,
    documents: [...version.documents].sort((left, right) => (
      left.kind === right.kind ? numberOf(left) - numberOf(right) : left.kind === 'character' ? -1 : 1
    )),
  }));
  const index: WikiReferenceIndex = wikiReferenceIndexSchema.parse({
    versions: ordered.map(({ version, coreVersions, documents }) => ({
      version,
      coreVersions: [...coreVersions],
      characters: documents.filter(({ kind }) => kind === 'character').map(numberOf),
      lore: documents.filter(({ kind }) => kind === 'lore').map(numberOf),
    })),
  });
  return [
    { path: 'INDEX.md', content: renderGuide(ordered) },
    { path: 'index.json', content: `${JSON.stringify(index)}\n` },
    ...ordered.flatMap((version) => [
      { path: `${version.version}/INDEX.md`, content: renderVersionIndex(version) },
      ...version.documents.map((document) => ({
        path: referencePath(version.version, document.kind, numberOf(document)),
        content: renderReference(version.version, document),
      })),
    ]),
  ];
}
