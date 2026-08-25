import * as ReactMarkdownModule from 'react-markdown';
import type {
  Components,
  Options,
  UrlTransform,
} from 'react-markdown';
import * as remarkGfmModule from 'remark-gfm';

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

function unwrapDefault<Value>(value: unknown): Value {
  let current = value;
  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }
  return current as Value;
}

const ReactMarkdown = unwrapDefault<typeof ReactMarkdownModule.default>(
  ReactMarkdownModule.default ?? ReactMarkdownModule,
);
const remarkGfm = unwrapDefault<typeof remarkGfmModule.default>(
  remarkGfmModule.default ?? remarkGfmModule,
);

const markdownHeadingComponents: Pick<Components, MarkdownHeading> = {
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
  h6: 'h6',
};

export const defaultMarkdownUrlTransform = ReactMarkdownModule.defaultUrlTransform;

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
        remarkPlugins={[remarkGfm, ...remarkPlugins]}
        skipHtml={skipHtml}
        urlTransform={urlTransform}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
