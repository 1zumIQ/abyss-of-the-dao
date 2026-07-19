import { describe, expect, it } from '@jest/globals';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  RegistryTargetCoreDependencyPath,
  relationFieldId,
  relationsEqual,
} from './RelationsEditor';

describe('RelationsEditor navigation and reconciliation', () => {
  it('creates a deterministic form control id for an exact relation target', () => {
    expect(relationFieldId({
      kind: 'dependency',
      targetId: 'mod:example/tools',
    })).toBe('relation-dependency-mod%3Aexample%2Ftools');
  });

  it('compares relation records semantically instead of by insertion order', () => {
    expect(relationsEqual({
      dependencies: { 'mod:beta': '^2.0.0', 'mod:alpha': '^1.0.0' },
      conflicts: {},
    }, {
      dependencies: { 'mod:alpha': '^1.0.0', 'mod:beta': '^2.0.0' },
      conflicts: {},
    })).toBe(true);
  });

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

    expect(markup).toContain('已知根依赖链路');
    expect(markup).toContain('daoyuan.lorebook');
    expect(markup).toContain('daoyuan.core');
    expect(markup).toContain('5.2.0');
  });
});
