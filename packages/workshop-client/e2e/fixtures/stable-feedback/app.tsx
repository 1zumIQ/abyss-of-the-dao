import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';

function Fixture() {
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState(0);
  return <main style={{ maxWidth: '58rem', marginInline: 'auto', padding: '1rem' }}>
    <h1>Stable layout feedback · Asynchronous state</h1>
    <Button onClick={() => setStale(!stale)}>Fail refresh</Button>
    <StaleData error={stale ? new Error('Fixture refresh failed') : null} onRetry={() => setStale(false)}>
      <label htmlFor="retained-name">Name being edited</label>
      <Input id="retained-name" defaultValue="Unsaved name" />
      <Button onClick={() => setSaved(saved + 1)}>Save content</Button>
      <p role="status">Save count: {saved}</p>
    </StaleData>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
