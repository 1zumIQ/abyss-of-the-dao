import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function sharedStyle(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('shared account settings dialog CSS contract', () => {
  it('customizes dialog geometry without relying on stylesheet order', () => {
    const dialog = sharedStyle('../../../../../../packages/ui/src/styles/dialog.css');
    const accountSettings = sharedStyle(
      '../../../../../../packages/ui/src/styles/account-settings-dialog.css',
    );

    expect(dialog).toContain('width: var(--dialog-content-width,');
    expect(dialog).toContain('padding: var(--dialog-content-padding, 2rem);');
    expect(dialog).toContain('width: var(--dialog-content-compact-width,');
    expect(dialog).toContain('padding: var(--dialog-content-compact-padding, 1.5rem);');
    expect(accountSettings).toContain('--dialog-content-width: min(calc(100vw - 5vw), 48rem);');
    expect(accountSettings).toContain('--dialog-content-padding: 0;');
    expect(accountSettings).toContain('--dialog-content-compact-padding: 0;');
  });
});
