import {
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacetField,
} from '@daoyuan/content/wiki-dataset/character-facets';
import type { WikiEntryEditorView } from '@daoyuan/workshop-administration/domain';
import {
  wikiEntryContentSchema,
  type WikiEntryContent,
} from '@daoyuan/content/wiki-dataset/entry-content';

/** The editor's text fields. Lists are edited one item per line. */
export type WikiEntryForm = Readonly<{
  title: string;
  aliases: string;
  keywords: string;
  summary: string;
  body: string;
  /** Lore only. */
  category: string;
  /** Characters only: one value per facet; an empty one is unknown. */
  facets: Readonly<Record<WikiCharacterFacetField, string>>;
  /** Characters only: the other properties, one `name: value` per line. */
  extras: string;
}>;

const noFacets = Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, ''])) as
  Readonly<Record<WikiCharacterFacetField, string>>;

function lines(text: string): string[] {
  return [...new Set(text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0))];
}

export function wikiEntryFormOfContent(content: WikiEntryContent): WikiEntryForm {
  return {
    title: content.title,
    aliases: content.aliases.join('\n'),
    keywords: content.keywords.join('\n'),
    summary: content.summary,
    body: content.body,
    category: content.kind === 'lore' ? content.category : '',
    facets: content.kind === 'character' ? { ...noFacets, ...content.facets } : noFacets,
    extras: content.kind === 'character'
      ? Object.entries(content.extras).map(([name, value]) => `${name}: ${value}`).join('\n')
      : '',
  };
}

/** The form an editor starts from: the head's content, else the released source entry. */
export function initialWikiEntryForm(view: Pick<WikiEntryEditorView, 'head' | 'source'>): WikiEntryForm {
  if (view.head !== null) return wikiEntryFormOfContent(view.head.content);
  return {
    title: view.source?.name ?? '',
    aliases: '',
    keywords: view.source?.keys.join('\n') ?? '',
    summary: '',
    body: view.source?.text ?? '',
    category: '',
    facets: noFacets,
    extras: '',
  };
}

/** Whether two forms hold the same text in every field. */
export function sameWikiEntryForm(left: WikiEntryForm, right: WikiEntryForm): boolean {
  return left.title === right.title
    && left.aliases === right.aliases
    && left.keywords === right.keywords
    && left.summary === right.summary
    && left.body === right.body
    && left.category === right.category
    && left.extras === right.extras
    && WIKI_CHARACTER_FACET_FIELDS.every((field) => left.facets[field] === right.facets[field]);
}

/** The content a form describes, or null when it does not satisfy the contract. */
export function wikiEntryContentOfForm(
  form: WikiEntryForm,
  kind: WikiEntryContent['kind'],
): WikiEntryContent | null {
  const text = {
    title: form.title.trim(),
    aliases: lines(form.aliases),
    keywords: lines(form.keywords),
    summary: form.summary.trim(),
    body: form.body,
  };
  // An empty facet is unknown and is not sent.
  const facets = Object.fromEntries(WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => {
    const value = form.facets[field].trim();
    return value.length === 0 ? [] : [[field, value] as const];
  }));
  let extras: Record<string, string> | null = {};
  for (const line of lines(form.extras)) {
    const separator = line.search(/[:：]/u);
    const name = separator < 0 ? '' : line.slice(0, separator).trim();
    const value = separator < 0 ? '' : line.slice(separator + 1).trim();
    if (name.length === 0 || value.length === 0 || Object.hasOwn(extras, name)) {
      extras = null;
      break;
    }
    extras[name] = value;
  }
  if (kind === 'character' && extras === null) return null;
  const parsed = wikiEntryContentSchema.safeParse(
    kind === 'character'
      ? { ...text, kind, facets, extras }
      : { ...text, kind, category: form.category.trim() },
  );
  return parsed.success ? parsed.data : null;
}
