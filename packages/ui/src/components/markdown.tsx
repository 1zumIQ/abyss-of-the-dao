import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type Options,
  type UrlTransform,
} from 'react-markdown';
import remarkGfm from 'remark-gfm';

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
