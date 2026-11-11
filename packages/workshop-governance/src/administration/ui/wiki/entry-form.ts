import {
  wikiEntryContentSchema,
  type WikiEntryContent,
  type WikiEntryEditorView,
} from '@daoyuan/workshop-governance/administration/domain';

/** The editor's text fields. Lists are edited one item per line. */
export type WikiEntryForm = Readonly<{
  title: string;
  aliases: string;
  keywords: string;
  summary: string;
  body: string;
  /** Lore only. */
  category: string;
  /** Characters only: one `name: value` per line. */
  facets: string;
}>;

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
    facets: content.kind === 'character'
      ? Object.entries(content.facets).map(([name, value]) => `${name}: ${value}`).join('\n')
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
    facets: '',
  };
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
  let facets: Record<string, string> | null = {};
  for (const line of lines(form.facets)) {
    const separator = line.search(/[:：]/u);
    const name = separator < 0 ? '' : line.slice(0, separator).trim();
    const value = separator < 0 ? '' : line.slice(separator + 1).trim();
    if (name.length === 0 || value.length === 0 || Object.hasOwn(facets, name)) {
      facets = null;
      break;
    }
    facets[name] = value;
  }
  if (kind === 'character' && facets === null) return null;
  const parsed = wikiEntryContentSchema.safeParse(
    kind === 'character'
      ? { ...text, kind, facets }
      : { ...text, kind, category: form.category.trim() },
  );
  return parsed.success ? parsed.data : null;
}
