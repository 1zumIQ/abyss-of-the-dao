import { createRoot } from 'react-dom/client';
import { AuthoringMarkdownPreview } from '../../../src/authoring/ui/components/markdown-view/AuthoringMarkdownPreview';

const query = new URLSearchParams(window.location.search);
const source = `### 1.1.0

Workshop images are supported; refresh the status bar to use them.

### 1.0.0

Draft recovery preserves content that has not been sent.
` + (query.has('long') ? '\nRelease notes for later versions.\n'.repeat(40) + '\nEnd of release notes.\n' : '');

// The production safe Markdown renderer and README layout styles are exercised
// without draft editing/session transport. The query selects the split or preview view.
const view = query.has('split') ? 'split' : 'preview';
createRoot(document.getElementById('root')!).render(
  <section className="c-readme">
    <div className="c-readme__panel">
      <div className="c-readme__bar" />
      <div className={`c-readme__doc c-readme__doc--${view}`}>
        {view === 'split' ? <div className="c-readme__pane" aria-hidden="true" /> : null}
        <AuthoringMarkdownPreview assets={[]} className="c-readme__preview" emptyClassName="c-readme__empty"
          emptyMessage="README is empty" label="Safe README preview" value={source} />
      </div>
    </div>
  </section>,
);
