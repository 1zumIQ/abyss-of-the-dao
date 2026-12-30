import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type Options,
  type UrlTransform,
} from 'react-markdown';
import type { Parents, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';

type MarkdownHeading = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

export type MarkdownComponents = Omit<Components, MarkdownHeading>;
export type MarkdownRemarkPlugins = NonNullable<Options['remarkPlugins']>;
export type MarkdownUrlTransform = UrlTransform;

export interface MarkdownProps {
  source: string;
  components?: MarkdownComponents;
  remarkPlugins?: MarkdownRemarkPlugins;
  skipHtml: boolean;
  urlTransform?: MarkdownUrlTransform;
  className?: string;
  label?: string;
}

const markdownHeadingComponents: Pick<Components, MarkdownHeading> = {
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
  h6: 'h6',
};

export const defaultMarkdownUrlTransform = defaultUrlTransform;

/** A text's tables may be filled up to this many cells together. */
const MAX_FILLED_TABLE_CELLS = 20_000;

/**
 * Every short row is filled up to its header's columns, so a few kilobytes of author text can ask for millions of
 * cells. Tables past the limit keep the cells their author wrote.
 */
function remarkBoundTables() {
  return (tree: Root) => {
    let filled = 0;
    visit(tree, 'table', (table) => {
      filled += (table.align?.length ?? 0) * table.children.length;
      if (filled > MAX_FILLED_TABLE_CELLS) table.align = null;
    });
  };
}

/** Elements nested deeper than this can exhaust the stack that draws them. */
const MAX_NESTING = 100;

const LINE_MARKER = String.raw`[\t ]*(?:>|[-*+][\t ]|\d{1,9}[.)][\t ])`;
/** Quote and list markers past the limit at the start of a line, which the parser itself takes seconds to nest. */
const EXCESS_MARKERS = new RegExp(`^((?:${LINE_MARKER}){${MAX_NESTING}})(?:${LINE_MARKER})+`, 'gm');

/** The words under a node, in order. */
function wordsOf(parent: Parents): string {
  const words: string[] = [];
  const rest = [...parent.children].reverse();
  for (let node = rest.pop(); node; node = rest.pop()) {
    if ('children' in node) rest.push(...[...node.children].reverse());
    else if ('value' in node) words.push(node.value);
  }
  return words.join('\n');
}

/** Author text can open an element with every few characters. Past the limit only its words remain. */
function remarkBoundNesting() {
  return (tree: Root) => {
    let parents: Parents[] = [tree];
    for (let depth = 0; depth < MAX_NESTING && parents.length > 0; depth += 1) {
      parents = parents.flatMap(({ children }) => children.flatMap((node) => ('children' in node ? [node] : [])));
    }
    for (const parent of parents) {
      Object.assign(parent, { type: 'paragraph', children: [{ type: 'text', value: wordsOf(parent) }] });
    }
  };
}

/** Neutral DaoYuan Markdown structure; each surface still owns trust and business plugins. */
export function Markdown({
  className,
  components,
  label,
  remarkPlugins = [],
  skipHtml,
  source,
  urlTransform,
}: MarkdownProps) {
  return (
    <div
      className={className ? `c-markdown ${className}` : 'c-markdown'}
      aria-label={label}
    >
      <ReactMarkdown
        components={{ ...components, ...markdownHeadingComponents }}
        remarkPlugins={[remarkGfm, remarkBoundNesting, remarkBoundTables, ...remarkPlugins]}
        skipHtml={skipHtml}
        urlTransform={urlTransform}
      >
        {source.replace(EXCESS_MARKERS, '$1')}
      </ReactMarkdown>
    </div>
  );
}
