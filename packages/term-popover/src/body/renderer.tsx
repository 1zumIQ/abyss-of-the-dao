import { memo } from 'react';
import { MarkdownBody } from './MarkdownBody';

/** The Markdown parser in the browser: the section loads this module only when it has to draw a body itself. */
export const BrowserMarkdownBody = memo(MarkdownBody);
