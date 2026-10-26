import { createRoot } from 'react-dom/client';
import { AuthoringMarkdownPreview } from '../../../src/authoring/ui/components/markdown-view/AuthoringMarkdownPreview';

const query = new URLSearchParams(window.location.search);
const source = `### 1.1.0

Workshop images are supported; refresh the status bar to use them.

### 1.0.0

Draft recovery preserves content that has not been sent.
` + (query.has('long') ? '\nRelease notes for later versions.\n'.repeat(40) + '\nEnd of release notes.\n' : '');

// The production safe Markdown renderer and README layout styles are exercised
// without draft editing/session transport. The shell selects the two panel modes.
createRoot(document.getElementById('root')!).render(
  <div className={query.has('split') ? 'c-readme__split' : undefined}>
    {query.has('split') ? <div aria-hidden="true" /> : null}
    <AuthoringMarkdownPreview assets={[]} className="c-readme__preview" emptyClassName="c-readme__empty"
      emptyMessage="README is empty" label="Safe README preview" value={source} />
  </div>,
);
