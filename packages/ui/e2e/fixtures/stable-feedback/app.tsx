import { createRoot } from 'react-dom/client';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Separator } from '@daoyuan/ui/separator';

const selectFixture = window.location.pathname === '/native-select';

createRoot(document.getElementById('root')!).render(
  window.location.pathname === '/dialog' ? (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Retract every message of this send?</DialogTitle>
      </DialogContent>
    </Dialog>
  ) : window.location.pathname === '/state-variants' ? (
    <main style={{ width: '18rem' }}>
      <Checkbox aria-label="Chosen" defaultChecked />
      <Checkbox aria-label="Not chosen" />
      <Separator decorative={false} />
    </main>
  ) : window.location.pathname === '/disclosure' ? (
    <main>
      <details className="c-disclosure">
        <summary>Entries</summary>
        <a href="#entry">First entry</a>
      </details>
      <a href="#next">Next group</a>
    </main>
  ) : <main style={{ maxWidth: '58rem', marginInline: 'auto', padding: '1rem' }}>
    {selectFixture ? (
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '0.5rem', width: '18rem' }}>
        <NativeSelect aria-label="Entry type" defaultValue="script">
          <NativeSelectOption value="script">Script</NativeSelectOption>
        </NativeSelect>
        <p>Regex and script entries are created by importing a Tavern JSON file.</p>
      </div>
    ) : (
      <>
        <h1>Stable layout feedback · Full help</h1>
        <HelpHint label="Full help">{Array.from({ length: 80 }, (_, index) => <p key={index}>Paragraph {index + 1}: Complete help content tests reading and internal scrolling in a bounded viewport.</p>)}</HelpHint>
      </>
    )}
  </main>,
);
