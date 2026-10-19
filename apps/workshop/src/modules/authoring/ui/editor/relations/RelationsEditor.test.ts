import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { RegistryTargetCoreDependencyPath } from './RelationsEditor';

describe('RegistryTargetCoreDependencyPath', () => {
  it('renders the trusted Registry dependency path without deriving a replacement', () => {
    const markup = renderToStaticMarkup(
      createElement(RegistryTargetCoreDependencyPath, { target: {
        kind: 'component',
        targetId: 'daoyuan.lorebook',
        displayName: '世界书',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [{
          declaredById: 'daoyuan.lorebook',
          targetId: 'daoyuan.core',
          range: '5.2.0',
        }],
      } }),
    );

    expect(markup).toContain('daoyuan.lorebook');
    expect(markup).toContain('daoyuan.core');
    expect(markup).toContain('5.2.0');
  });
});
