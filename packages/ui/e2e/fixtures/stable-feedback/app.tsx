import { createRoot } from 'react-dom/client';
import { HelpHint } from '@daoyuan/ui/help-hint';

createRoot(document.getElementById('root')!).render(
  <main style={{ maxWidth: '58rem', marginInline: 'auto', padding: '1rem' }}>
    <h1>Stable layout feedback · Full help</h1>
    <HelpHint label="Full help">{Array.from({ length: 80 }, (_, index) => <p key={index}>Paragraph {index + 1}: Complete help content tests reading and internal scrolling in a bounded viewport.</p>)}</HelpHint>
  </main>,
);
