import 'server-only';

import { stringify as stringifyYaml } from 'yaml';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';

/** The parts every Markdown representation is assembled from. */

type FrontmatterValue = string | string[];
type FrontmatterRecord = Record<string, FrontmatterValue>;

const YAML_STRINGIFY_OPTIONS = {
  version: '1.2',
  schema: 'core',
  collectionStyle: 'block',
  defaultKeyType: 'PLAIN',
  defaultStringType: 'QUOTE_DOUBLE',
  doubleQuotedAsJSON: true,
  singleQuote: false,
  blockQuote: false,
  lineWidth: 0,
  aliasDuplicateObjects: false,
  directives: false,
} as const;

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';

/** A Markdown representation and the canonical URL its frontmatter names. */
export type MarkdownDocument = Readonly<{ markdown: string; canonicalUrl: string }>;

export function createMarkdownDocumentResponse({ markdown, canonicalUrl }: MarkdownDocument): Response {
  return textResponse(markdown, MARKDOWN_CONTENT_TYPE, { Link: `<${canonicalUrl}>; rel="canonical"` });
}

export function createMarkdownSitemapResponse(
  markdown: string,
  cacheHeaders: Readonly<Record<string, string>>,
): Response {
  return textResponse(markdown, MARKDOWN_CONTENT_TYPE, cacheHeaders);
}

export function createLlmsTxtResponse(text: string): Response {
  return textResponse(text, TEXT_CONTENT_TYPE);
}

function textResponse(body: string, contentType: string, headers: Readonly<Record<string, string>> = {}): Response {
  return new Response(body, {
    headers: { ...headers, 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' },
  });
}

/**
 * Assembles one representation: its frontmatter, which names its title and
 * canonical URL, its heading, its parts and the documents around it.
 */
export function markdownDocument({ siteUrl, title, canonicalPath, frontmatter, parts, navigation }: Readonly<{
  siteUrl: URL;
  title: string;
  canonicalPath: string;
  /** Leading fields, then the fields that follow the title and canonical URL. */
  frontmatter: readonly [Record<string, FrontmatterValue | undefined>, Record<string, FrontmatterValue | undefined>?];
  parts: readonly string[];
  navigation: readonly MarkdownLink[];
}>): MarkdownDocument {
  const canonicalUrl = absolutePublicUrl(siteUrl, canonicalPath);
  const [leading, trailing] = frontmatter;
  const markdown = joinMarkdownParts([
    serializeFrontmatter(frontmatterRecord({ ...leading, title, canonical: canonicalUrl, ...trailing })),
    `# ${title}`,
    ...parts,
    '## Navigation',
    linkList(siteUrl, navigation),
  ]);
  return { markdown: `${markdown}\n`, canonicalUrl };
}

function serializeFrontmatter(frontmatter: FrontmatterRecord): string {
  return `---\n${stringifyYaml(frontmatter, YAML_STRINGIFY_OPTIONS).trimEnd()}\n---`;
}

function frontmatterRecord(values: Record<string, FrontmatterValue | undefined>): FrontmatterRecord {
  const record: FrontmatterRecord = {};
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      const cleaned = nonEmptyArray(value);
      if (cleaned.length > 0) record[key] = cleaned;
      continue;
    }

    const cleaned = nonEmpty(value);
    if (cleaned) record[key] = cleaned;
  }
  return record;
}

export function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function nonEmptyArray(values: readonly string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}

export function metadataList(items: Array<[label: string, value: string | undefined]>): string {
  return items
    .map(([label, value]) => {
      const cleaned = nonEmpty(value);
      return cleaned ? `- ${label}: ${cleaned}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

export function joinMarkdownParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
}

export type MarkdownLink = Readonly<{ label: string; path: string; description?: string }>;

/** Links to public paths, one list item each. */
export function linkList(siteUrl: URL, links: readonly MarkdownLink[]): string {
  return links.map(({ label, path, description }) => {
    const suffix = description ? `: ${description}` : '';
    return `- [${escapeMarkdownLinkLabel(label)}](${markdownLinkUrl(siteUrl, path)})${suffix}`;
  }).join('\n');
}

/** A link destination: the absolute URL with the parentheses that URL encoding keeps, which would end it early, encoded. */
export function markdownLinkUrl(siteUrl: URL, path: string): string {
  return absolutePublicUrl(siteUrl, path).replaceAll('(', '%28').replaceAll(')', '%29');
}

function escapeMarkdownLinkLabel(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}
